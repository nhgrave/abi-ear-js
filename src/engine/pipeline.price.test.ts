import { describe, expect, it } from 'vitest'
import { framePrice } from './pipeline'
import type { GridScan } from './vision/types'
import { tooltip, tooltipDigitModels } from '../test-utils/tooltip'

const M = tooltipDigitModels()
const { gray, rect } = tooltip(64, [{ text: '216.000' }, { text: '270.000', struck: true }])
const scan = (overlays = [rect]): GridScan => ({ geometry: { x0: 0, y0: 0, pitch: 64, cols: 9, rows: 11 }, boxes: [], uncertain: new Set(), overlays })
// o tooltip nasce junto da ponta da seta: na gravação 2026-11-07-160851, a seta fica 3 px acima do tooltip e ~50 px
// para dentro dele
const cursor = (dx: number, dy: number) => ({ t: 1, x: rect[0] + 50 + dx, y: rect[1] - 3 + dy, score: 0.95 })

describe('price of the frame (tooltip next to the cursor)', () => {
  it('reads the tooltip next to the cursor on the Purchase tab', () => {
    expect(framePrice(gray, scan(), 'purchase', cursor(0, 0), M)).toEqual({ x: rect[0] + 50, y: rect[1] - 3, gross: 270000, charged: 216000 })
  })

  it('reads nothing on the Sell tab (the Recycling Station shows the sell price)', () => {
    expect(framePrice(gray, scan(), 'sell', cursor(0, 0), M)).toBeNull()
    expect(framePrice(gray, scan(), null, cursor(0, 0), M)).toBeNull()
    expect(framePrice(gray, scan(), undefined, cursor(0, 0), M)).toBeNull()
  })

  it('reads nothing when the tooltip is more than a cell away from the cursor (a tooltip left from the box before)', () => {
    expect(framePrice(gray, scan(), 'purchase', cursor(0, -2 * 64), M)).toBeNull()
  })

  it('reads nothing without the cursor, a tooltip or the digit models', () => {
    expect(framePrice(gray, scan(), 'purchase', null, M)).toBeNull()
    expect(framePrice(gray, scan([]), 'purchase', cursor(0, 0), M)).toBeNull()
    expect(framePrice(gray, scan(), 'purchase', cursor(0, 0), null)).toBeNull()
  })

  it('takes the tooltip nearest to the cursor', () => {
    const far: [number, number, number, number] = [rect[0], rect[1] + 3 * 64, rect[2], rect[3] + 3 * 64]
    expect(framePrice(gray, scan([far, rect]), 'purchase', cursor(0, 0), M)?.gross).toBe(270000)
  })
})
