/** Ferramenta: a visão da página com filtros de imagem parecidos com os da NVIDIA (image-filters.ts) nos quadros
 * gravados. Positivos: os quadros dos labels-truth.json (vendedor aberto, cursor fora das caixas), até 4 por gravação.
 * Negativos: os quadros de .claude/skills/replay-testing/negatives.txt (Sell, armazém, saque: telas com grid que não
 * são o vendedor). Para cada filtro: vendedor aceito (aba Purchase pela cor, pela regra relativa ou pelos rótulos),
 * caixas iguais às do quadro original, categorias lidas, e negativos aceitos por engano.
 * Rodada à mão, pulada sem ABI_PROBE_RECS:
 *
 * ABI_PROBE_RECS=<pasta das gravações> ABI_PROBE_OUT=<arquivo> npx vitest run src/engine/filters.probe.test.ts
 *
 * ABI_PROBE_FILTERS=<nome,nome>: só esses filtros do banco (padrão todos).
 * ABI_PROBE_NEG=0: sem os negativos (bem mais rápido; a calibração não muda a aba).
 * ABI_PROBE_LEVELS=1: com a calibração dos níveis pelo grid (um quadro só: mede, corrige e procura de novo).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'jpeg-js'
import { describe, it } from 'vitest'
import { mergeLabelModels } from '../live/label-data'
import { FILTER_BANK, parseFilter, type Img } from './image-filters'
import { scanVendor, vendorByLabels } from './pipeline'
import { rgbaToGray } from './vision/image'
import { readLabels, type LabelModels } from './vision/label-reader'
import type { GridScan } from './vision/types'
import { vendorTab } from './vision/vendor-tab'
import { applyLut, isReference, levelsLut, measureLevels } from './vision/levels'

const RECS = process.env.ABI_PROBE_RECS
const OUT = process.env.ABI_PROBE_OUT
const ONLY = process.env.ABI_PROBE_FILTERS?.split(',')
const LEVELS = process.env.ABI_PROBE_LEVELS === '1' // com a calibração dos níveis pelo grid (levels.ts)

const boxKey = (b: { col: number; row: number; w: number; h: number }) => `${b.col},${b.row},${b.w}x${b.h}`

function load(rec: string, frame: string): Img {
  const raw = decode(readFileSync(join(RECS!, rec, 'frames', `${frame}.jpg`)), { useTArray: true, formatAsRGBA: true })
  return { w: raw.width, h: raw.height, data: new Uint8ClampedArray(raw.data) }
}

describe.skipIf(!RECS || !OUT)('filters probe', () => {
  it('measures the vision under image filters', () => {
    const models = mergeLabelModels(
      ['public/data/labels/en.json', 'public/data/labels/pt.json'].map((f) => JSON.parse(readFileSync(f, 'utf8')) as LabelModels),
    )!
    const see = (img: Img) => {
      const g = rgbaToGray(img.data, img.w, img.h)
      let scan = scanVendor(g, null)
      // a calibração num quadro só (a página usa a mediana de algumas varreduras): mede, corrige e procura de novo
      if (scan && LEVELS) {
        const l = measureLevels(g, scan.geometry)
        if (l && !isReference(l)) {
          applyLut(g, levelsLut(l), Math.floor(g.w / 2))
          scan = scanVendor(g, null)
        }
      }
      if (!scan) return { scan, accepted: false, labels: 0 }
      const labels = readLabels(g, scan.geometry, scan.boxes, models)
      const tab = vendorTab(img, scan.geometry)
      return { scan, accepted: tab === 'purchase' || (tab === null && vendorByLabels(labels, scan.geometry)), labels: labels.filter((r) => r.label !== null).length }
    }

    const pos: { id: string; img: Img }[] = []
    for (const rec of readdirSync(RECS!).sort()) {
      const truth = join(RECS!, rec, 'labels-truth.json')
      if (!existsSync(truth)) continue
      const t = JSON.parse(readFileSync(truth, 'utf8')) as { frames: { frame: string }[] }
      const pick = t.frames.filter((_, i) => i % Math.max(1, Math.floor(t.frames.length / 4)) === 0).slice(0, 4)
      for (const { frame } of pick) pos.push({ id: `${rec}/${frame}`, img: load(rec, frame) })
    }
    const neg = (process.env.ABI_PROBE_NEG === '0' ? '' : readFileSync('.claude/skills/replay-testing/negatives.txt', 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split(' '))
      .filter(([rec, frame]) => existsSync(join(RECS!, rec, 'frames', `${frame}.jpg`)))
      .map(([rec, frame]) => ({ id: `${rec}/${frame}`, img: load(rec, frame) }))

    // o gabarito é o quadro original
    const ref = new Map<string, { scan: GridScan | null; labels: number }>()
    for (const p of pos) {
      const r = see(p.img)
      ref.set(p.id, { scan: r.scan, labels: r.labels })
    }
    const n = [...ref.values()].filter((r) => r.scan).length
    const out = [`positivos: ${pos.length} quadros (${n} com grid sem filtro); negativos: ${neg.length}`]
    const pc = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '-').padStart(4)
    for (const [name, spec] of FILTER_BANK) {
      if (ONLY && !ONLY.includes(name)) continue
      const f = parseFilter(spec)
      let accepted = 0
      let boxes = 0
      let boxTotal = 0
      let labels = 0
      let labelTotal = 0
      for (const p of pos) {
        const base = ref.get(p.id)!
        if (!base.scan) continue
        const want = new Set(base.scan.boxes.map(boxKey))
        boxTotal += want.size
        labelTotal += base.labels
        const r = see(f(p.img))
        if (!r.scan || !r.accepted) continue
        accepted++
        boxes += r.scan.boxes.filter((b) => want.has(boxKey(b))).length
        labels += r.labels
      }
      let falsePos = 0
      for (const q of neg) if (see(f(q.img)).accepted) falsePos++
      out.push(`${name.padEnd(18)} vendedor ${pc(accepted, n)}  caixas ${pc(boxes, boxTotal)}  categorias ${pc(labels, labelTotal)}  negativos aceitos ${falsePos}`)
    }
    writeFileSync(OUT!, out.join('\n') + '\n')
  })
})
