import { describe, expect, it } from 'vitest'
import { readPrice, priceGlyphs, type Rect } from './price-reader'
import { LEVEL, tooltip, tooltipDigitModels } from '../../test-utils/tooltip'

const M = tooltipDigitModels()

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
