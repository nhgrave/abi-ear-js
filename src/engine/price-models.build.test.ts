/** Ferramenta: constrói os modelos de dígito do preço do tooltip a partir de gravações. O preço certo vem do gabarito
 * `prices-truth.json` da pasta da gravação (quadros com um tooltip, conferidos a olho): `gross` é o bruto (o riscado,
 * à direita, quando há desconto) e `charged` o cobrado (à esquerda), ou null sem desconto.
 *
 * ABI_PRICE_BUILD=<pastas de gravação, separadas por vírgula> ABI_PRICE_OUT=<arquivo.json> \
 *   npx vitest run src/engine/price-models.build.test.ts
 * Opcional: ABI_PRICE_MIN_SCORE e ABI_PRICE_MARGIN (limiares gravados no arquivo).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { scanVendor } from './pipeline'
import { rgbaToGray, type Gray } from './vision/image'
import { buildDigitModels, priceGlyphs } from './vision/price-reader'

const DIRS = process.env.ABI_PRICE_BUILD
const OUT = process.env.ABI_PRICE_OUT
const TEXT_LEVEL = 110

type PriceTruth = { language: string; frames: { frame: string; gross: number; charged: number | null }[] }

function gray(path: string): Gray {
  const img = decode(readFileSync(path), { useTArray: true, formatAsRGBA: true })
  return rgbaToGray(img.data as unknown as Uint8ClampedArray, img.width, img.height)
}

describe.skipIf(!DIRS || !OUT)('digit models from recordings', () => {
  it('builds one model per digit from the tooltips of the ground truth', () => {
    const samples: { digit: number; mask: Float32Array }[] = []
    const missed: string[] = []
    for (const dir of DIRS!.split(',')) {
      const path = join(dir, 'prices-truth.json')
      if (!existsSync(path)) continue
      for (const f of (JSON.parse(readFileSync(path, 'utf8')) as PriceTruth).frames) {
        // os números como aparecem: o cobrado à esquerda, o bruto riscado à direita
        const want = (f.charged !== null ? [f.charged, f.gross] : [f.gross]).map((n) => [...String(n)].map(Number))
        const g = gray(join(dir, 'frames', `${f.frame}.jpg`))
        const scan = scanVendor(g, null)
        let line: Float32Array[][] | undefined
        for (const rect of scan?.overlays ?? []) {
          line = priceGlyphs(g, rect, scan!.geometry.pitch, TEXT_LEVEL).find(
            (l) => l.length === want.length && l.every((n, i) => n.length === want[i].length),
          )
          if (line) break
        }
        if (!line) {
          missed.push(`${dir.split('/').pop()}/${f.frame}: ${scan ? `${scan.overlays.length} tooltip(s), contagem de dígitos diferente` : 'sem vendedor'}`)
          continue
        }
        line.forEach((n, i) => n.forEach((mask, k) => samples.push({ digit: want[i][k], mask })))
      }
    }
    const models = buildDigitModels(samples, {
      textLevel: TEXT_LEVEL,
      minScore: Number(process.env.ABI_PRICE_MIN_SCORE ?? 0.7),
      margin: Number(process.env.ABI_PRICE_MARGIN ?? 0.1),
    })
    // os modelos do nome do tooltip (title-models.build.test.ts) moram no mesmo arquivo: ficam
    // (só com o mesmo nível de texto: as assinaturas dos nomes dependem dele)
    const before = existsSync(OUT!) ? (JSON.parse(readFileSync(OUT!, 'utf8')) as { textLevel?: number; titles?: unknown }) : null
    const titles = before?.textLevel === models.textLevel ? before.titles : undefined
    const json = JSON.stringify(titles !== undefined ? { ...models, titles } : models)
    writeFileSync(OUT!, json)
    const count = (d: number) => samples.filter((s) => s.digit === d).length
    const summary = [
      `${OUT}: ${models.digits.length} dígitos, ${(json.length / 1024).toFixed(1)} KB`,
      ...models.digits.map(({ digit }) => `  ${digit}: ${count(digit)} amostras`),
      `quadros sem amostra: ${missed.length}`,
      ...missed.map((m) => `  ${m}`),
    ].join('\n')
    writeFileSync(`${OUT}.txt`, summary)
    expect(models.digits.length).toBeGreaterThan(0)
  }, 30 * 60_000)
})
