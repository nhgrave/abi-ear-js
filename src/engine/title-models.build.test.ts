/** Ferramenta: constrói os modelos do nome da categoria no alto do tooltip (`vision/tooltip-title.ts`) e grava junto dos
 * modelos de dígito (campo `titles` do arquivo, que a página já carrega).
 *
 * A categoria certa de cada tooltip é o rótulo da caixa sob o cursor no mesmo quadro, lido pelos modelos de rótulo,
 * com o cursor na mesma caixa nos quadros dos últimos TITLE_REST_MS (o tooltip da caixa de antes acompanha o cursor
 * por um instante). As amostras que o primeiro modelo lê como outra categoria são descartadas (tooltip atrasado, rótulo
 * lido errado) e o modelo é refeito sem elas.
 *
 * ABI_TITLE_BUILD=<pasta:idioma,pasta:idioma,...> ABI_TITLE_OUT=<digits.json> ABI_LABEL_MODELS=<en.json,pt.json> \
 *   npx vitest run src/engine/title-models.build.test.ts
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { scanVendor } from './pipeline'
import { CursorTracker } from './vision/cursor'
import { rgbaToGray, type Gray } from './vision/image'
import { readLabels, type LabelModels } from './vision/label-reader'
import type { DigitModels, Rect } from './vision/price-reader'
import { arrowArea, buildTitleModels, readTitle, titleSignature, type TitleSignature } from './vision/tooltip-title'
import { mergeLabelModels } from '../live/label-data'

const BUILD = process.env.ABI_TITLE_BUILD
const OUT = process.env.ABI_TITLE_OUT
const MODELS = process.env.ABI_LABEL_MODELS
const STEP_MS = 100 // um quadro a cada 100 ms, como a página
const MAX_MS = Number(process.env.ABI_TITLE_MAX_MS ?? Infinity) // só o começo de cada gravação (para conferir rápido)
const TITLE_REST_MS = 300
const MIN_SCORE = 0.8
const MARGIN = 0.08

function gray(path: string): Gray {
  const img = decode(readFileSync(path), { useTArray: true, formatAsRGBA: true })
  return rgbaToGray(img.data as unknown as Uint8ClampedArray, img.width, img.height)
}

const dist = ([x0, y0, x1, y1]: Rect, x: number, y: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))

describe.skipIf(!BUILD || !OUT || !MODELS)('tooltip title models', () => {
  it('builds one model per category and language from the tooltips in the recordings', () => {
    const labels = mergeLabelModels(MODELS!.split(',').map((f) => JSON.parse(readFileSync(f, 'utf8')) as LabelModels))!
    const digits = JSON.parse(readFileSync(OUT!, 'utf8')) as DigitModels
    const samples: { label: string; lang: string; sig: TitleSignature; where: string }[] = []
    for (const entry of BUILD!.split(',')) {
      const [dir, lang] = entry.split(':') as [string, string]
      if (!existsSync(join(dir, 'frames'))) continue
      const frames = readdirSync(join(dir, 'frames'))
        .filter((f) => f.endsWith('.jpg'))
        .map((f) => Number(f.slice(0, -4)))
        .sort((a, b) => a - b)
      const cursor = new CursorTracker()
      // a caixa sob o cursor em cada quadro (retângulo na tela e rótulo), enquanto ela aparece: com o tooltip à mostra
      // ela fica coberta e some da varredura, então vale a dos quadros de antes, com o cursor ainda dentro dela
      const recent: { t: number; x: number; y: number; rect: Rect | null; label: string | null }[] = []
      let last = -Infinity
      for (const t of frames) {
        if (t - last < STEP_MS) continue
        if (t - frames[0]! > MAX_MS) break
        last = t
        const g = gray(join(dir, 'frames', `${t}.jpg`))
        const scan = scanVendor(g, null)
        const c = scan ? cursor.find(g, t, scan.geometry) : null
        while (recent.length && t - recent[0]!.t > TITLE_REST_MS + 2 * STEP_MS) recent.shift()
        if (!scan || !c) {
          recent.length = 0
          continue
        }
        const { x0, y0, pitch: p } = scan.geometry
        const box = scan.boxes.find((b) => !b.clipped && c.x >= x0 + b.col * p && c.x < x0 + (b.col + b.w) * p && c.y >= y0 + b.row * p && c.y < y0 + (b.row + b.h) * p)
        const rect: Rect | null = box ? [x0 + box.col * p, y0 + box.row * p, x0 + (box.col + box.w) * p, y0 + (box.row + box.h) * p] : null
        const label = box ? (readLabels(g, scan.geometry, [box], labels)[0]?.label ?? null) : null
        recent.push({ t, x: c.x, y: c.y, rect, label })
        if (scan.overlays.length === 0) continue
        const tip = scan.overlays.map((r) => ({ r, d: dist(r, c.x, c.y) })).filter((o) => o.d <= p).sort((a, b) => a.d - b.d)[0]?.r
        if (!tip) continue
        // a caixa: a última vista com rótulo, com o cursor dentro dela em todos os quadros dos últimos TITLE_REST_MS
        const known = [...recent].reverse().find((r) => r.rect !== null && r.label !== null)
        if (!known) continue
        const [ra, rb, rc, rd] = known.rect!
        const inside = (r: { x: number; y: number }) => r.x >= ra && r.x < rc && r.y >= rb && r.y < rd
        const window = recent.filter((r) => t - r.t <= TITLE_REST_MS)
        if (t - recent[0]!.t < TITLE_REST_MS || !window.every(inside)) continue
        const sig = titleSignature(g, tip, p, digits.textLevel, arrowArea(c.x, c.y, p))
        if (sig) samples.push({ label: known.label!, lang, sig, where: `${dir.split('/').pop()} ${t}` })
      }
    }
    expect(samples.length).toBeGreaterThan(0)
    const first = buildTitleModels(samples, { minScore: MIN_SCORE, margin: MARGIN })
    const kept = samples.filter((s) => readTitle(s.sig, first) === s.label)
    const dropped = samples.filter((s) => !kept.includes(s))
    const titles = buildTitleModels(kept, { minScore: MIN_SCORE, margin: MARGIN })
    // conferência: cada amostra guardada contra o modelo final
    const wrong = kept.filter((s) => readTitle(s.sig, titles) !== s.label)
    writeFileSync(OUT!, JSON.stringify({ ...digits, titles }))
    const count = (xs: typeof samples) => {
      const m = new Map<string, number>()
      for (const s of xs) m.set(`${s.lang} ${s.label}`, (m.get(`${s.lang} ${s.label}`) ?? 0) + 1)
      return [...m].sort().map(([k, n]) => `  ${k}: ${n}`).join('\n')
    }
    writeFileSync(
      `${OUT}.titles.txt`,
      `amostras: ${samples.length}, descartadas: ${dropped.length}, erradas no modelo final: ${wrong.length}\n` +
        `por categoria:\n${count(kept)}\ndescartadas:\n${dropped.map((s) => `  ${s.where} ${s.lang} ${s.label} -> ${readTitle(s.sig, first)}`).join('\n')}\n`,
    )
  })
})
