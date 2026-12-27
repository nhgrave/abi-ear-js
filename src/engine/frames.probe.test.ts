/** Ferramenta: olha os quadros de uma gravação com a mesma visão da página, sem o áudio nem a sessão (a sessão é o
 * replay). Rodada à mão, pulada sem ABI_PROBE_DIR.
 *
 * ABI_PROBE_DIR=<pasta da gravação> ABI_PROBE_MODE=<modo> ABI_PROBE_OUT=<arquivo> npx vitest run src/engine/frames.probe.test.ts
 *
 * Modos:
 * - timeline: um quadro a cada ABI_PROBE_STEP ms (padrão 2000) entre ABI_PROBE_FROM e ABI_PROBE_TO: vendedor na tela,
 *   caixas, células incertas e caixas com texto sem categoria. Para achar quando o vendedor está aberto.
 * - boxes: os quadros de ABI_PROBE_FRAMES (nomes sem .jpg, separados por vírgula): cada caixa com a categoria lida, as
 *   duas melhores notas e as marcas (cortada, lit). Para montar o labels-truth.json e conferir leituras.
 * - truth: as caixas do labels-truth.json da gravação: nota da categoria certa e a melhor das outras. Para ver se
 *   as categorias parecidas ficam longe da nota mínima.
 * - prices: os quadros com tooltip (um a cada ABI_PROBE_STEP ms, padrão 300, entre ABI_PROBE_FROM e ABI_PROBE_TO, ou
 *   os de ABI_PROBE_FRAMES): o retângulo do tooltip e o preço lido com ABI_PROBE_DIGITS (padrão
 *   public/data/labels/digits.json, se existir). Com prices-truth.json na gravação, confere os quadros dele.
 * - revealed: um quadro a cada ABI_PROBE_STEP ms (padrão 500) entre ABI_PROBE_FROM e ABI_PROBE_TO, pela visão da
 *   página (aba Purchase): cada caixa revelada, na primeira vez que aparece, com a cor média do fundo (a raridade).
 * Modelos: ABI_PROBE_MODELS (arquivos separados por vírgula; padrão en.json e pt.json juntos, como a página).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'jpeg-js'
import { describe, it } from 'vitest'
import { mergeLabelModels } from '../live/label-data'
import { FramePipeline, scanVendor } from './pipeline'
import { rgbaToGray, type Gray } from './vision/image'
import { labelScores, readLabels, type LabelModels } from './vision/label-reader'
import { readPrice, type DigitModels } from './vision/price-reader'
import type { BoxRect } from './vision/types'

const DIR = process.env.ABI_PROBE_DIR
const MODE = process.env.ABI_PROBE_MODE ?? 'timeline'
const OUT = process.env.ABI_PROBE_OUT

type Truth = { frames: { frame: string; boxes: (Omit<BoxRect, 'clipped'> & { label: string })[] }[] }
type PriceTruth = { language: string; frames: { frame: string; gross: number; charged: number | null }[] }

function gray(name: string): Gray {
  const img = decode(readFileSync(join(DIR!, 'frames', `${name}.jpg`)), { useTArray: true, formatAsRGBA: true })
  return rgbaToGray(img.data as unknown as Uint8ClampedArray, img.width, img.height)
}

const top2 = (scores: Map<string, number>) => [...scores].sort((a, b) => b[1] - a[1]).slice(0, 2)
const fmt = ([l, s]: [string, number]) => `${l} ${s.toFixed(2)}`

describe.skipIf(!DIR || !OUT)('frames probe', () => {
  it('writes what the vision sees in the frames', () => {
    const files = (process.env.ABI_PROBE_MODELS ?? 'public/data/labels/en.json,public/data/labels/pt.json').split(',')
    const models = mergeLabelModels(files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as LabelModels))!
    const out: string[] = []

    if (MODE === 'timeline') {
      const names = readdirSync(join(DIR!, 'frames')).filter((f) => f.endsWith('.jpg')).map((f) => Number(f.slice(0, -4))).sort((a, b) => a - b)
      const step = Number(process.env.ABI_PROBE_STEP ?? 2000)
      const to = Number(process.env.ABI_PROBE_TO ?? names[names.length - 1])
      let next = Number(process.env.ABI_PROBE_FROM ?? names[0])
      for (const t of names) {
        if (t < next || t > to) continue
        next = t + step
        const g = gray(String(t))
        const scan = scanVendor(g, null)
        if (!scan) {
          out.push(`${t} ${new Date(t).toISOString()} sem vendedor`)
          continue
        }
        const reads = readLabels(g, scan.geometry, scan.boxes, models)
        const unread = reads.filter((r) => r.hasText && r.label === null).length
        out.push(`${t} ${new Date(t).toISOString()} caixas=${scan.boxes.length} incertas=${scan.uncertain.size} sem_categoria=${unread}`)
      }
    } else if (MODE === 'boxes') {
      for (const f of (process.env.ABI_PROBE_FRAMES ?? '').split(',').filter(Boolean)) {
        const g = gray(f)
        const scan = scanVendor(g, null)
        if (!scan) {
          out.push(`== ${f} sem vendedor`)
          continue
        }
        out.push(`== ${f} ${new Date(Number(f)).toISOString()} grid ${JSON.stringify(scan.geometry)} incertas=[${[...scan.uncertain].join(' ')}] tooltips=${JSON.stringify(scan.overlays)}`)
        const reads = readLabels(g, scan.geometry, scan.boxes, models)
        for (const b of scan.boxes) {
          const r = reads.find((x) => x.col === b.col && x.row === b.row)
          const label = b.clipped ? '(cortada)' : (r?.label ?? (r?.hasText ? '?' : '-'))
          const notes = b.clipped ? '' : top2(labelScores(g, scan.geometry, b, models)).map(fmt).join(' | ')
          out.push(`  b(${b.col},${b.row},${b.w},${b.h}) ${label}${b.lit ? ' lit' : ''}   ${notes}`)
        }
      }
    } else if (MODE === 'truth') {
      const path = join(DIR!, 'labels-truth.json')
      if (!existsSync(path)) throw new Error(`sem labels-truth.json em ${DIR}`)
      for (const f of (JSON.parse(readFileSync(path, 'utf8')) as Truth).frames) {
        const g = gray(f.frame)
        const scan = scanVendor(g, null)
        for (const t of f.boxes) {
          if (!scan) continue
          const sc = labelScores(g, scan.geometry, { ...t, clipped: false }, models)
          const rival = [...sc].filter(([l]) => l !== t.label).sort((a, b) => b[1] - a[1])[0]
          out.push(`${t.label} w${t.w}: própria ${(sc.get(t.label) ?? NaN).toFixed(2)} | melhor outra ${rival ? fmt(rival) : '-'}`)
        }
      }
    } else if (MODE === 'revealed') {
      const names = readdirSync(join(DIR!, 'frames')).filter((f) => f.endsWith('.jpg')).map((f) => Number(f.slice(0, -4))).sort((a, b) => a - b)
      const step = Number(process.env.ABI_PROBE_STEP ?? 500)
      const to = Number(process.env.ABI_PROBE_TO ?? names[names.length - 1])
      let next = Number(process.env.ABI_PROBE_FROM ?? names[0])
      const pipe = new FramePipeline(models)
      const seen = new Set<string>()
      let hint = null
      for (const t of names) {
        if (t < next || t > to) continue
        next = t + step
        const img = decode(readFileSync(join(DIR!, 'frames', `${t}.jpg`)), { useTArray: true, formatAsRGBA: true })
        const rgba = { w: img.width, h: img.height, data: img.data as unknown as Uint8ClampedArray }
        const g = rgbaToGray(rgba.data, rgba.w, rgba.h)
        const r = pipe.process(g, t, hint, rgba)
        if (r.scan) hint = r.scan.geometry
        for (const b of r.revealed ?? []) {
          const label = r.labels.find((x) => x.col === b.col && x.row === b.row && x.w === b.w && x.h === b.h)?.label ?? '-'
          const key = `${b.col},${b.row},${b.w},${b.h},${label}`
          if (seen.has(key)) continue
          seen.add(key)
          out.push(`${t} ${new Date(t).toISOString()} b(${b.col},${b.row},${b.w},${b.h}) ${label} rgb=${b.color.map((v) => v.toFixed(0)).join(',')}`)
        }
      }
    } else if (MODE === 'prices') {
      const digitsPath = process.env.ABI_PROBE_DIGITS ?? 'public/data/labels/digits.json'
      const digits = existsSync(digitsPath) ? (JSON.parse(readFileSync(digitsPath, 'utf8')) as DigitModels) : null
      const truthPath = join(DIR!, 'prices-truth.json')
      const truth = existsSync(truthPath) ? (JSON.parse(readFileSync(truthPath, 'utf8')) as PriceTruth) : null
      const want = new Map((truth?.frames ?? []).map((f) => [f.frame, f]))
      let frames = (process.env.ABI_PROBE_FRAMES ?? '').split(',').filter(Boolean)
      if (frames.length === 0) {
        const names = readdirSync(join(DIR!, 'frames')).filter((f) => f.endsWith('.jpg')).map((f) => Number(f.slice(0, -4))).sort((a, b) => a - b)
        const step = Number(process.env.ABI_PROBE_STEP ?? 300)
        const to = Number(process.env.ABI_PROBE_TO ?? names[names.length - 1])
        let next = Number(process.env.ABI_PROBE_FROM ?? names[0])
        for (const t of names) {
          if (t < next || t > to) continue
          next = t + step
          frames.push(String(t))
        }
        frames = [...new Set([...frames, ...want.keys()])].sort()
      }
      let right = 0
      let wrong = 0
      for (const f of frames) {
        const g = gray(f)
        const scan = scanVendor(g, null)
        const t = want.get(f)
        if (!scan || scan.overlays.length === 0) {
          if (t) (wrong++, out.push(`${f} sem tooltip; gabarito ${t.gross}/${t.charged ?? '-'}`))
          continue
        }
        const reads = scan.overlays.map((r) => {
          const p = digits ? readPrice(g, r, scan.geometry.pitch, digits) : null
          return `[${r.map(Math.round).join(',')}] ${p ? `${p.gross}/${p.charged ?? '-'}` : digits ? '?' : ''}`
        })
        let mark = ''
        if (t && digits) {
          const ok = scan.overlays.some((r) => {
            const p = readPrice(g, r, scan.geometry.pitch, digits)
            return p !== null && p.gross === t.gross && p.charged === t.charged
          })
          if (ok) right++
          else wrong++
          mark = ok ? ' ✓ gabarito' : ` ✗ gabarito ${t.gross}/${t.charged ?? '-'}`
        }
        out.push(`${f} ${reads.join(' ')}${mark}`)
      }
      if (truth) out.push(`gabarito: ${right} certos, ${wrong} errados de ${want.size}`)
    } else {
      throw new Error(`modo desconhecido: ${MODE} (timeline, boxes, truth ou prices)`)
    }
    writeFileSync(OUT!, out.join('\n') + '\n')
  }, 30 * 60_000)
})
