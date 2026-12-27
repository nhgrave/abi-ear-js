import { describe, expect, it } from 'vitest'
import type { Gray } from './image'
import { applyLut, isReference, LevelsTracker, levelsLut, measureLevels, REFERENCE } from './levels'
import type { GridGeometry } from './types'

// grid do vendedor em 1080p: caixas 1x1 com fundo 16, bordas 66 e um rótulo de texto 191 no alto de cada uma; a
// última linha é de células vazias (fundo 3, divisórias 40), o preto da imagem
const G: GridGeometry = { x0: 1255, y0: 190, pitch: 64, cols: 9, rows: 6 }
const W = 1920
const H = 1080

function vendor(f: (v: number) => number = (v) => v): Gray {
  const data = new Uint8Array(W * H).fill(f(3))
  const p = G.pitch
  for (let r = 0; r < G.rows; r++) {
    for (let c = 0; c < G.cols; c++) {
      const ox = G.x0 + c * p
      const oy = G.y0 + r * p
      for (let y = oy; y < oy + p; y++) {
        for (let x = ox; x < ox + p; x++) {
          const border = y === oy || x === ox
          if (r === G.rows - 1) {
            data[y * W + x] = f(border ? 40 : 3)
            continue
          }
          // "letras": traços de 2 px a cada 6 px na faixa do rótulo (de 0,08 a 0,25 da célula)
          const text = y >= oy + 5 && y < oy + 16 && x >= ox + 4 && x < ox + 44 && (x - ox) % 6 < 2
          data[y * W + x] = f(border ? 66 : text ? 191 : 16)
        }
      }
    }
  }
  return { w: W, h: H, data }
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

describe('measureLevels', () => {
  it('measures background, border and text of the boxes without a filter as the reference', () => {
    const l = measureLevels(vendor(), G)!
    expect(l).toMatchObject({ bg: 16, border: 66, text: 191 })
    expect(l.cells).toBe(G.cols * (G.rows - 1))
    expect(isReference(l)).toBe(true)
  })

  it('sees the levels moved by a brightness filter', () => {
    const l = measureLevels(vendor((v) => clamp(v + 40)), G)!
    expect(l).toMatchObject({ bg: 56, border: 106, text: 231 })
    expect(isReference(l)).toBe(false)
  })

  it('gives nothing without enough boxes with text', () => {
    const g = vendor()
    g.data.fill(16)
    expect(measureLevels(g, G)).toBeNull()
  })
})

describe('levelsLut', () => {
  it('takes the filtered levels back to the reference', () => {
    for (const f of [(v: number) => clamp(v + 40), (v: number) => clamp((v - 128) * 0.7 + 128), (v: number) => clamp(v * 0.7)]) {
      const g = vendor(f)
      applyLut(g, levelsLut(measureLevels(g, G)!))
      expect(isReference(measureLevels(g, G)!)).toBe(true)
    }
  })

  it('takes border and text back with the darks crushed (gamma 1.6), the background staying dark', () => {
    const g = vendor((v) => clamp(255 * (v / 255) ** 1.6))
    applyLut(g, levelsLut(measureLevels(g, G)!))
    const l = measureLevels(g, G)!
    expect(Math.abs(l.border - REFERENCE.border)).toBeLessThanOrEqual(2)
    expect(Math.abs(l.text - REFERENCE.text)).toBeLessThanOrEqual(2)
    expect(l.bg).toBeLessThanOrEqual(6)
  })

  it('keeps the crushed darks dark (background stuck to black)', () => {
    const lut = levelsLut({ black: 0, bg: 2, border: 30, text: 150, cells: 10 })
    expect(lut[0]).toBe(5)
    expect(lut[2]).toBe(5)
    expect(lut[30]).toBe(REFERENCE.border)
    expect(lut[150]).toBe(REFERENCE.text)
  })
})

describe('LevelsTracker', () => {
  it('has no curve without a filter', () => {
    const t = new LevelsTracker()
    for (let i = 0; i < 6; i++) expect(t.update(measureLevels(vendor(), G))).toBe(false)
    expect(t.lut).toBeNull()
  })

  it('makes a curve after a few agreeing measures with a filter, and the corrected image has the reference levels', () => {
    const t = new LevelsTracker()
    const raw = () => vendor((v) => clamp(v + 40))
    expect(t.update(measureLevels(raw(), G))).toBe(false)
    expect(t.update(measureLevels(raw(), G))).toBe(false)
    expect(t.update(measureLevels(raw(), G))).toBe(true)
    for (let i = 0; i < 6; i++) expect(t.update(measureLevels(raw(), G))).toBe(false)
    const g = raw()
    applyLut(g, t.lut!)
    expect(isReference(measureLevels(g, G)!)).toBe(true)
  })

  it('drops the curve when the filter is turned off', () => {
    const t = new LevelsTracker()
    for (let i = 0; i < 6; i++) t.update(measureLevels(vendor((v) => clamp(v + 40)), G))
    expect(t.lut).not.toBeNull()
    for (let i = 0; i < 6; i++) t.update(measureLevels(vendor(), G))
    expect(t.lut).toBeNull()
  })
})
