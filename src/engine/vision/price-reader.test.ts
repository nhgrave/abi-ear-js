import { describe, expect, it } from 'vitest'
import type { Gray } from './image'
import { buildDigitModels, priceGlyphs, readPrice, type Rect } from './price-reader'

// fonte de mentira 5 x 7 (1 = traço); na célula de 64 px cada unidade vira ~1,86 px e o dígito fica com 13 px de
// altura, como na gravação 2026-11-07-160851
const FONT: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  X: ['11111', '11111', '11111', '11111', '11111', '11111', '11111'], // borrão no lugar de um dígito
}
const TEXT = 200
const LEVEL = 110

type Num = { text: string; struck?: boolean }

/** Tooltip na tela: nome (blocos), linha do preço (moeda e números) e "F Adicionar" (blocos), fundo quase preto. */
function tooltip(pitch: number, numbers: Num[]): { gray: Gray; rect: Rect } {
  const s = (pitch / 64) * 1.86
  const W = Math.round(40 * s + 70 * s)
  const H = Math.round(45 * s)
  const w = W + 40
  const h = H + 40
  const data = new Uint8Array(w * h).fill(3)
  const ox = 20
  const oy = 20
  const fill = (x: number, y: number, fw: number, fh: number) => {
    for (let yy = Math.round(oy + y * s); yy < Math.round(oy + (y + fh) * s); yy++) {
      for (let xx = Math.round(ox + x * s); xx < Math.round(ox + (x + fw) * s); xx++) data[yy * w + xx] = TEXT
    }
  }
  for (let x = 3; x < 50; x += 4) fill(x, 3, 3, 7) // nome da categoria
  // linha do preço, em y = 15..22 (unidades)
  const py = 15
  fill(3, py, 9, 7) // moeda
  let x = 15
  for (const n of numbers) {
    const start = x
    for (const ch of n.text) {
      if (ch === '.') {
        fill(x, py + 6, 1, 1)
        x += 2
      } else if (ch === ',') {
        fill(x, py + 6, 1, 2)
        x += 2
      } else {
        FONT[ch].forEach((row, r) => [...row].forEach((v, c) => v === '1' && fill(x + c, py + r, 1, 1)))
        x += 6
      }
    }
    if (n.struck) fill(start, py + 3.5, x - 1 - start, 0.6)
    x += 4
  }
  fill(3, 30, 6, 7) // "F"
  for (let k = 12; k < 50; k += 4) fill(k, 31, 3, 6) // "Adicionar ao Carrinho"
  return { gray: { w, h, data }, rect: [ox, oy, ox + W, oy + H] }
}

/** Modelos montados com a mesma fonte, de dois tooltips que juntos têm todos os dígitos, riscados e não. */
function models() {
  const samples: { digit: number; mask: Float32Array }[] = []
  for (const nums of [
    [{ text: '12.345' }, { text: '67.890', struck: true }],
    [{ text: '67.890' }, { text: '12.345', struck: true }],
  ]) {
    const { gray, rect } = tooltip(64, nums)
    const line = priceGlyphs(gray, rect, 64, LEVEL)[0]
    nums.forEach((n, i) => [...n.text.replace(/\D/g, '')].forEach((d, k) => samples.push({ digit: Number(d), mask: line[i][k] })))
  }
  return buildDigitModels(samples, { textLevel: LEVEL, minScore: 0.6, margin: 0.05 })
}
const M = models()


describe('price in the vendor tooltip', () => {
  it('splits the price line into numbers and digits, without the coin and the thousands separator', () => {
    const { gray, rect } = tooltip(64, [{ text: '216.000' }, { text: '270.000', struck: true }])
    const lines = priceGlyphs(gray, rect, 64, LEVEL)
    expect(lines[0].map((n) => n.length)).toEqual([6, 6])
  })

  it('reads the gross price (the struck one) and the price charged', () => {
    const { gray, rect } = tooltip(64, [{ text: '216.000' }, { text: '270.000', struck: true }])
    expect(readPrice(gray, rect, 64, M)).toEqual({ gross: 270000, charged: 216000 })
  })

  it('reads a single price as the gross price', () => {
    const { gray, rect } = tooltip(64, [{ text: '24.000' }])
    expect(readPrice(gray, rect, 64, M)).toEqual({ gross: 24000, charged: null })
  })

  it('reads a comma as the thousands separator (the game in English)', () => {
    const { gray, rect } = tooltip(64, [{ text: '24,000' }])
    expect(readPrice(gray, rect, 64, M)).toEqual({ gross: 24000, charged: null })
  })

  it('reads at other cell sizes', () => {
    for (const pitch of [43, 85]) {
      const { gray, rect } = tooltip(pitch, [{ text: '350.000' }, { text: '470.000', struck: true }])
      expect(readPrice(gray, rect, pitch, M)).toEqual({ gross: 470000, charged: 350000 })
    }
  })

  it('reads nothing when a digit is a smudge', () => {
    const { gray, rect } = tooltip(64, [{ text: '2X.000' }])
    expect(readPrice(gray, rect, 64, M)).toBeNull()
  })

  it('reads nothing without the price line (only the name)', () => {
    const { gray, rect } = tooltip(64, [{ text: '24.000' }])
    const nameOnly: Rect = [rect[0], rect[1], rect[2], rect[1] + Math.round(12 * 1.86)]
    expect(readPrice(gray, nameOnly, 64, M)).toBeNull()
  })
})
