import { describe, expect, it } from 'vitest'
import { redCells } from './lifted'
import type { GridGeometry } from './types'

const g: GridGeometry = { x0: 100, y0: 50, pitch: 64, cols: 3, rows: 2 }

/** Imagem com as células na cor de fundo comum (18/20/20) e algumas pintadas. `x0`: a imagem começa nessa coluna. */
function image(paint: Record<string, [number, number, number]>, x0 = 0) {
  const w = 400 - x0
  const h = 200
  const data = new Uint8ClampedArray(4 * w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x + x0
      const c = Math.floor((sx - g.x0) / g.pitch)
      const r = Math.floor((y - g.y0) / g.pitch)
      const [R, G, B] = paint[`${c},${r}`] ?? [18, 20, 20]
      data.set([R, G, B, 255], 4 * (y * w + x))
    }
  }
  return { w, h, data, x0 }
}

describe('redCells', () => {
  it('finds the cells of a lifted box (55/18/16 in recording 2026-11-13-202426)', () => {
    const cells = redCells(image({ '1,0': [55, 18, 16], '1,1': [54, 16, 15] }), g)
    expect(cells).toEqual([
      [100 + 64 + 32, 50 + 32],
      [100 + 64 + 32, 50 + 64 + 32],
    ])
  })

  it('ignores ordinary, golden and purple cells', () => {
    expect(redCells(image({ '0,0': [18, 20, 20], '1,0': [90, 70, 20], '2,0': [60, 30, 70] }), g)).toEqual([])
  })

  it('reads a frame cut at x0 (the worker reads only the right half)', () => {
    expect(redCells(image({ '2,1': [55, 18, 16] }, 150), g)).toEqual([[100 + 128 + 32, 50 + 64 + 32]])
  })
})
