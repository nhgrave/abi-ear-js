import { describe, expect, it } from 'vitest'
import type { Gray } from './image'
import type { Rect } from './price-reader'
import { arrowArea, buildTitleModels, readTitle, titleSignature } from './tooltip-title'

const LEVEL = 110
const P = 64

/** Tooltip com um "nome" em blocos (cada letra uma coluna de 2 px com altura do padrão) e uma linha de preço
 * abaixo; `dx`: deslocamento do desenho, `letters`: alturas das letras (0 = espaço). */
function tooltip(letters: number[], dx = 0): { gray: Gray; rect: Rect } {
  const w = 400
  const h = 120
  const data = new Uint8Array(w * h).fill(3)
  const rect: Rect = [20, 10, 380, 100]
  letters.forEach((lh, i) => {
    for (let y = 30 - lh; y < 30; y++) for (let x = 0; x < 3; x++) if (lh > 0) data[y * w + 30 + dx + i * 5 + x] = 200
  })
  for (let y = 45; y < 58; y++) for (let x = 30; x < 120; x += 4) data[y * w + x + dx] = 200 // preço
  return { gray: { w, h, data }, rect }
}

const MC = [12, 8, 8, 12, 8, 0, 12, 8, 8, 12, 8, 12, 8] // "Mystery Cargo"
const MI = [12, 12, 8, 8, 12, 0, 8, 12, 12, 8, 8, 12, 12] // mesmo comprimento, outras letras
const UMC = [12, 8, 12, 8, 8, 12, 8, 12, 0, ...MC] // mais comprido
const sig = (letters: number[], dx = 0) => {
  const { gray, rect } = tooltip(letters, dx)
  return titleSignature(gray, rect, P, LEVEL)!
}
const models = buildTitleModels(
  [
    { label: 'Mystery Cargo', lang: 'en', sig: sig(MC) },
    { label: 'Military Items', lang: 'en', sig: sig(MI) },
    { label: 'Uncommon Mystery Cargo', lang: 'en', sig: sig(UMC) },
  ],
  { minScore: 0.7, margin: 0.1 },
)

describe('tooltip title', () => {
  it('reads the width of the name in cells', () => {
    expect(sig(MC).width).toBeCloseTo((13 * 5 - 2) / P, 2)
  })

  it('tells names apart by the letters and by the length, wherever the tooltip is', () => {
    expect(readTitle(sig(MC, 7), models)).toBe('Mystery Cargo')
    expect(readTitle(sig(MI, 3), models)).toBe('Military Items')
    expect(readTitle(sig(UMC, 1), models)).toBe('Uncommon Mystery Cargo')
  })

  it('reads nothing for a name that is not in the models (a revealed item)', () => {
    expect(readTitle(sig([8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8]), models)).toBeNull()
  })

  it('leaves out the mouse arrow drawn over the start of the name', () => {
    const { gray, rect } = tooltip(MC, 10)
    const [ax, ay] = [24, 22] // ponto do cursor: a seta desenhada de x 24 a 31, y 26 a 40, antes do nome (x 40)
    for (let y = ay + 4; y < ay + 19; y++) for (let x = ax; x < ax + 1 + Math.floor((y - ay - 4) / 2); x++) gray.data[y * gray.w + x] = 220
    const plain = sig(MC, 10)
    const withArrow = titleSignature(gray, rect, P, LEVEL, arrowArea(ax, ay, P))!
    expect(withArrow.width).toBeCloseTo(plain.width, 5)
    expect(readTitle(withArrow, models)).toBe('Mystery Cargo')
    expect(titleSignature(gray, rect, P, LEVEL)!.width).toBeGreaterThan(plain.width) // sem excluir, a seta entra
  })

  it('reads nothing from a tooltip cut by the right edge of the screen', () => {
    const { gray } = tooltip(MC)
    expect(titleSignature(gray, [20, 10, gray.w, 100], P, LEVEL)).toBeNull()
  })

  it('has no signature without text', () => {
    const { gray, rect } = tooltip([])
    gray.data.fill(3)
    expect(titleSignature(gray, rect, P, LEVEL)).toBeNull()
  })
})
