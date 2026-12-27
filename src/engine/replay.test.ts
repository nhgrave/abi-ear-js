/** Aceitação do motor: repete uma gravação real e compara com o que a página fez ao vivo durante a gravação (o
 * events.jsonl da pasta, gravado desde a v0.2.1). Gravação sem events.jsonl: lista a caixa de cada pegada, para
 * comparar com a rodada anterior.
 *
 * ABI_REPLAY=<pasta da gravação> npx vitest run src/engine/replay.test.ts
 * Opcional: ABI_REPLAY_OUT=<arquivo> grava a tabela (o vitest esconde o console de testes que passam);
 * ABI_LABEL_MODELS=<arquivos, separados por vírgula> lê os rótulos com esses modelos juntos;
 * ABI_REPLAY_FRAME_MS=<ms> intervalo mínimo entre quadros analisados (padrão 100, como a página ao vivo; 0 usa todos);
 * ABI_REPLAY_FILTER=<especificação>: filtro de imagem nos quadros, como os da NVIDIA ("sat=0,contrast=1.2"; veja
 *   image-filters.ts), para medir a visão com eles.
 * ABI_REPLAY_DROP=<0..1> e ABI_REPLAY_SEED=<n>: pula ao acaso essa fração dos quadros (a página ao vivo ocupada);
 * ABI_REPLAY_WINDOW=<de>,<até> janela da atribuição em ms antes do som (padrão a de attribution.ts), para comparar;
 * ABI_REPLAY_SNAPSHOTS=<t1>,<t2>... grava no resumo o grid da página (caixas, categoria, pegadas) no primeiro quadro
 * analisado depois de cada instante (ms da época, como os nomes dos quadros).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'jpeg-js'
import { describe, it } from 'vitest'
import { Listener, type ListenEvent } from './audio/listener'
import { SoundMatcher } from './audio/matcher'
import { WINDOW_MS } from './attribution'
import { Controller, type PickupOutcome, type PriceAssigned } from './controller'
import { Dataset } from './data/dataset'
import { FramePipeline, type FrameResult } from './pipeline'
import { rgbaToGray } from './vision/image'
import { parseFilter } from './image-filters'
import { cellKey } from './vision/types'
import type { LabelModels } from './vision/label-reader'
import type { DigitModels } from './vision/price-reader'
import { mergeLabelModels } from '../live/label-data'
import { PNG } from 'pngjs'
import { iconImage, type BoxImage } from './vision/revealed'
import { fixturePath, readF32, readJson } from '../test-utils/fixtures'

const DIR = process.env.ABI_REPLAY
const MODELS = process.env.ABI_LABEL_MODELS
const WHITEN = process.env.ABI_REPLAY_WHITEN !== '0' // pesos do ruído de fundo na escuta (como a página)
const LIFTED = process.env.ABI_REPLAY_LIFTED !== '0' // near-miss confirmado pela caixa levantada (como a página)
const FRAME_MS = Number(process.env.ABI_REPLAY_FRAME_MS ?? 100) // a página ao vivo analisa um quadro a cada 100 ms
// fração dos quadros pulados ao acaso (semente ABI_REPLAY_SEED): imita a página ao vivo ocupada, que analisa outros
// quadros que o replay; para achar diferenças que só aparecem ao vivo
const DROP = Number(process.env.ABI_REPLAY_DROP ?? 0)
const FILTER = parseFilter(process.env.ABI_REPLAY_FILTER ?? '') // filtro de imagem nos quadros (image-filters.ts)
let dropSeed = Number(process.env.ABI_REPLAY_SEED ?? 1) >>> 0
const dropNext = () => ((dropSeed = (Math.imul(dropSeed, 1103515245) + 12345) >>> 0) / 2 ** 32) < DROP
// janela da atribuição em teste (ABI_REPLAY_WINDOW=150,400): só para medir alternativas
if (process.env.ABI_REPLAY_WINDOW) WINDOW_MS.splice(0, 2, ...(process.env.ABI_REPLAY_WINDOW.split(',').map(Number) as [number, number]))
const NEAR_MS = 500 // pegada do replay a até isto da pegada ao vivo
const BLOCK = 4096

function readWavF32(path: string): Float32Array {
  const buf = readFileSync(path)
  let off = 12
  while (off < buf.length) {
    const id = buf.toString('ascii', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'data') {
      const out = new Float32Array(size / 4)
      new Uint8Array(out.buffer).set(buf.subarray(off + 8, off + 8 + size))
      return out
    }
    off += 8 + size
  }
  throw new Error('WAV sem bloco data')
}

type LivePickup = {
  type: 'pickup'
  t: number
  sound: string
  outcome: 'assigned' | 'unassigned'
  reason: string | null
  box: { col: number; row: number; w: number; h: number; label: string | null } | null
}

/** As pegadas que a página ouviu ao vivo, do events.jsonl da gravação (vazio se a gravação não tem). */
function readLivePickups(dir: string): LivePickup[] | null {
  const path = join(dir, 'events.jsonl')
  if (!existsSync(path)) return null
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { type: string })
    .filter((e): e is LivePickup => e.type === 'pickup')
}

describe.skipIf(!DIR)('replay of a real recording', () => {
  it('agrees with the live page', () => {
    const session = readJson<{ audioStartEpochMs: number }>(join(DIR!, 'session.json'))
    const audio = readWavF32(join(DIR!, 'audio.wav'))
    const frames = readdirSync(join(DIR!, 'frames'))
      .filter((f) => f.endsWith('.jpg'))
      .map((f) => ({ t: Number(f.slice(0, -4)), path: join(DIR!, 'frames', f) }))
      .sort((a, b) => a.t - b.t)

    const raw = readJson<{ sounds: { id: number; pickup: string }[] }>(fixturePath('merchant.json'))
    const ds = new Dataset(raw)
    const matcher = new SoundMatcher()
    for (const s of raw.sounds) matcher.addReference(s.id, readF32(fixturePath('sounds', `${s.pickup}.f32`)), s.pickup)
    const listener = new Listener(matcher, { whiten: WHITEN })
    const controller = new Controller(ds)
    controller.setProfile('auto') // o padrão da página
    // ícones das caixas reveladas, como a página os baixa de data/icons
    const iconCache = new Map<string, BoxImage>()
    controller.icons = (id, w, h) => {
      const key = `${id}:${w}x${h}`
      let img = iconCache.get(key)
      if (!img) {
        const png = PNG.sync.read(readFileSync(join('public/data/icons', `${Math.trunc(id)}.png`)))
        img = iconImage({ w: png.width, h: png.height, data: png.data }, w, h)
        iconCache.set(key, img)
      }
      return img
    }
    const revealedSeen = new Set<number>()
    const revealedLines: string[] = []
    const noteRevealed = (t: number) => {
      for (const b of controller.session.boxes.values()) {
        if (b.revealedItem === null || revealedSeen.has(b.uid)) continue
        revealedSeen.add(b.uid)
        revealedLines.push(`  ${new Date(t).toISOString()} (${b.col}, ${b.row}) ${b.w}x${b.h} ${b.label ?? 'sem categoria'}: ${ds.items.get(b.revealedItem)?.name}`)
      }
    }
    // dígitos do preço do tooltip, como a página baixa de data/labels/digits.json (ABI_DIGIT_MODELS troca o arquivo)
    const digitsPath = process.env.ABI_DIGIT_MODELS ?? 'public/data/labels/digits.json'
    const digits = existsSync(digitsPath) ? readJson<DigitModels>(digitsPath) : null
    const pipeline = new FramePipeline(MODELS ? mergeLabelModels(MODELS.split(',').map((f) => readJson<LabelModels>(f))) : null, digits)
    const prices = { tooltips: 0, assigned: 0, invalid: 0, boxes: new Set<number>(), ms: [] as number[], lines: [] as string[] }
    const notePrice = (r: FrameResult, assigned: PriceAssigned[]) => {
      if (r.price) prices.tooltips++
      for (const a of assigned) notePriced(r, a)
    }
    const notePriced = (r: FrameResult, a: PriceAssigned) => {
      prices.assigned++
      const box = controller.session.boxes.get(cellKey(a.box.col, a.box.row))
      if (box) prices.boxes.add(box.uid)
      const typeId = a.box.label !== null ? (ds.typeIds.get(a.box.label) ?? null) : null
      if (ds.hasPoolAt(controller.profiles(), typeId, a.gross)) return
      prices.invalid++
      prices.lines.push(`  ${new Date(r.t).toISOString()} (${a.box.col}, ${a.box.row}) ${a.box.w}x${a.box.h} ${a.box.label ?? 'sem categoria'}: ${a.gross}${a.charged !== null ? `/${a.charged}` : ''} sem pool nos perfis ${controller.profiles().join(',')}`)
    }
    let heardTotal = 0
    const labelMs: number[] = []
    const heardLines: string[] = [] // gravação sem events.jsonl: a caixa de cada pegada, para comparar rodadas
    /** Caixa (ou motivo), nota e origem de uma pegada do replay, para as listas de diferenças. */
    const describeOut = (out: PickupOutcome) => {
      const b = out.kind === 'assigned' ? controller.session.boxByUid(out.uid) : null
      const where = b ? `(${b.col}, ${b.row}) ${b.w}x${b.h} ${b.label ?? 'sem categoria'}` : `? (${out.kind === 'unassigned' ? out.reason : '-'})`
      return `${where}, nota ${out.event.score.toFixed(2)}${out.event.lifted ? ', caixa levantada' : ''}`
    }
    // o que a página fez ao vivo: mesma base de tempo da gravação
    const live = readLivePickups(DIR!)
    const liveMatched = new Set<LivePickup>()
    const liveCounts: Record<string, number> = {}
    const liveDiffs: string[] = []
    // pegadas na mesma caixa (coluna, tamanho, categoria) com a linha diferente: a sessão ancora as linhas no primeiro
    // scan, e o replay e o ao vivo podem ter começado em quadros diferentes (a diferença é constante)
    const rowShifted: { delta: number; line: string }[] = []
    const compareLive = (out: PickupOutcome) => {
      if (!live) return
      const tally = (k: string) => (liveCounts[k] = (liveCounts[k] ?? 0) + 1)
      const l = live
        .filter((q) => !liveMatched.has(q) && Math.abs(q.t - out.event.t) <= NEAR_MS)
        .sort((a, b) => Math.abs(a.t - out.event.t) - Math.abs(b.t - out.event.t))[0]
      if (!l) {
        liveDiffs.push(`${new Date(out.event.t).toISOString()} só no replay: ${describeOut(out)}`)
        return tally('só no replay')
      }
      liveMatched.add(l)
      const ours = out.kind === 'assigned' ? controller.session.boxByUid(out.uid) : null
      const where = (b: LivePickup['box']) => (b ? `(${b.col}, ${b.row}) ${b.w}x${b.h} ${b.label ?? 'sem categoria'}` : '-')
      const same =
        out.kind === l.outcome &&
        (out.kind === 'assigned'
          ? !!ours && !!l.box && ours.col === l.box.col && ours.row === l.box.row && ours.w === l.box.w && ours.h === l.box.h
          : out.reason === l.reason)
      if (same) {
        tally('igual')
        if (ours && l.box && ours.label !== l.box.label) {
          tally('categoria diferente')
          liveDiffs.push(`${new Date(l.t).toISOString()} categoria: ao vivo ${l.box.label}, replay ${ours.label}`)
        }
        return
      }
      tally('diferente')
      const replay = out.kind === 'assigned' ? where(ours && { col: ours.col, row: ours.row, w: ours.w, h: ours.h, label: ours.label }) : `? (${out.reason})`
      const atLive = l.outcome === 'assigned' ? where(l.box) : `? (${l.reason})`
      const line = `${new Date(l.t).toISOString()} ao vivo ${atLive}; replay ${replay}`
      liveDiffs.push(line)
      if (ours && l.box && ours.col === l.box.col && ours.w === l.box.w && ours.h === l.box.h && ours.label === l.box.label) {
        rowShifted.push({ delta: ours.row - l.box.row, line })
      }
    }

    const judge = (out: PickupOutcome) => {
      heardTotal++
      if (live) compareLive(out)
      else heardLines.push(`${new Date(out.event.t).toISOString()} ${describeOut(out)}`)
    }

    // o grid como a página mostraria, nos instantes pedidos
    const snapAt = (process.env.ABI_REPLAY_SNAPSHOTS ?? '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b)
    const snapshots: string[] = []
    const snapshot = (t: number) => {
      while (snapAt.length && t >= snapAt[0]) {
        snapAt.shift()
        const v = controller.view()
        snapshots.push(
          `grid em ${new Date(t).toISOString()} (quadro ${t}, linha do topo da tela ${v.rowOffset}):\n` +
            v.boxes
              .map((b) => `  (${b.col}, ${b.row}) ${b.w}x${b.h} ${b.label ?? 'sem categoria'}${b.picks ? ` pegas ${b.picks}` : ''}`)
              .join('\n'),
        )
      }
    }

    // quadros e blocos de áudio em ordem de tempo, como chegariam ao vivo
    let fi = 0
    let lifted = 0 // pegadas abaixo do limite confirmadas pela caixa levantada
    let leveled = 0 // quadros corrigidos pela curva dos níveis (filtro de imagem)
    let lastFrameT = -Infinity
    const msPerSample = 1000 / 48000
    for (let start = 0; start < audio.length; start += BLOCK) {
      const tStart = session.audioStartEpochMs + start * msPerSample
      while (fi < frames.length && frames[fi].t <= tStart) {
        if (frames[fi].t - lastFrameT < FRAME_MS || (DROP > 0 && dropNext())) {
          fi++
          continue
        }
        lastFrameT = frames[fi].t
        const raw = decode(readFileSync(frames[fi].path), { useTArray: true, formatAsRGBA: true })
        const img = FILTER({ w: raw.width, h: raw.height, data: raw.data as unknown as Uint8ClampedArray })
        const gray = rgbaToGray(img.data, img.w, img.h)
        const r = pipeline.process(gray, frames[fi].t, controller.hint(), { w: img.w, h: img.h, data: img.data })
        if (r.leveled) leveled++
        if (r.labelMs !== undefined) labelMs.push(r.labelMs)
        if (r.priceMs !== undefined) prices.ms.push(r.priceMs)
        notePrice(r, controller.onFrame(r))
        for (const out of controller.confirmLifted(frames[fi].t)) {
          lifted++
          judge(out)
        }
        noteRevealed(frames[fi].t)
        snapshot(frames[fi].t)
        fi++
      }
      for (const e of listener.push(audio.subarray(start, start + BLOCK), tStart)) {
        if (e.kind === 'pickup') judge(controller.onPickup(e as Extract<ListenEvent, { kind: 'pickup' }>))
        else if (LIFTED) controller.onNearMiss(e)
      }
    }
    labelMs.sort((a, b) => a - b)
    const ms = (q: number) => (labelMs.length ? labelMs[Math.min(labelMs.length - 1, Math.floor(q * labelMs.length))].toFixed(1) : '-')
    const labelSummary = MODELS ? `leitura por varredura: p95 ${ms(0.95)} ms, máximo ${ms(1)} ms (${labelMs.length} varreduras)\n` : ''
    if (live) liveCounts['só ao vivo'] = live.length - liveMatched.size
    // a diferença de linha mais comum, se explica ao menos 3 pegadas: essas contam como iguais
    const deltas = new Map<number, number>()
    for (const { delta } of rowShifted) deltas.set(delta, (deltas.get(delta) ?? 0) + 1)
    const [shift, shiftN] = [...deltas].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
    if (shiftN >= 3) {
      const moved = new Set(rowShifted.filter((x) => x.delta === shift).map((x) => x.line))
      liveCounts['diferente'] -= moved.size
      liveCounts['igual'] = (liveCounts['igual'] ?? 0) + moved.size
      liveCounts[`igual com a linha ${shift > 0 ? '+' : ''}${shift}`] = moved.size
      liveDiffs.splice(0, liveDiffs.length, ...liveDiffs.filter((x) => !moved.has(x)))
    }
    const liveSummary = live
      ? `ao vivo (${live.length} pegadas no events.jsonl): ${JSON.stringify(liveCounts)}\n${liveDiffs.join('\n')}\n`
      : 'ao vivo: a gravação não tem events.jsonl\n'
    const heardSummary = `${heardTotal} pegadas ouvidas\n${heardLines.map((x) => `${x}\n`).join('')}`
    const liftedSummary = `pegadas confirmadas pela caixa levantada: ${lifted}\n${leveled ? `quadros com a curva dos níveis: ${leveled}\n` : ''}`
    prices.ms.sort((a, b) => a - b)
    const p95 = prices.ms.length ? prices.ms[Math.min(prices.ms.length - 1, Math.floor(0.95 * prices.ms.length))].toFixed(1) : '-'
    const priceSummary = digits
      ? `preços: ${prices.assigned} gravados em ${prices.boxes.size} caixas, ${prices.invalid} fora das pools, de ${prices.tooltips} tooltips lidos (leitura do preço: p95 ${p95} ms por varredura)\n${prices.lines.map((x) => `${x}\n`).join('')}`
      : ''
    const revealedSummary = `caixas reveladas identificadas: ${revealedLines.length}\n${revealedLines.map((x) => `${x}\n`).join('')}`
    const summary = `${DIR}\n${heardSummary}${liftedSummary}${liveSummary}${labelSummary}${priceSummary}${revealedSummary}${snapshots.map((x) => `${x}\n`).join("")}`
    console.log(summary)
    if (process.env.ABI_REPLAY_OUT) writeFileSync(process.env.ABI_REPLAY_OUT, summary)
  }, 90 * 60_000)
})
