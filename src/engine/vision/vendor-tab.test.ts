import { describe, expect, it } from 'vitest'
import type { GridGeometry } from './types'
import { relativeTab, vendorTab, warm } from './vendor-tab'

// grid do Field Merchant em 1080p: 9 colunas de 64 px a partir de (1255, 190); a barra das abas fica em y 119..147
const G: GridGeometry = { x0: 1255, y0: 190, pitch: 64, cols: 9, rows: 11 }
const W = 1920
const H = 1080
const TAB = [40, 21, 11] // aba ativa
const OFF = [15, 17, 17] // aba inativa

function image(paint: (x: number, y: number) => number[] | null) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = paint(x, y) ?? [8, 8, 8]
      data.set([c[0], c[1], c[2], 255], (y * W + x) * 4)
    }
  return { w: W, h: H, data }
}

const inBar = (y: number) => y >= 119 && y < 147
const mid = G.x0 + (G.cols * G.pitch) / 2
const bar = (active: 'left' | 'right') => (x: number, y: number) =>
  inBar(y) && x >= G.x0 + 35 && x < G.x0 + G.cols * G.pitch - 35 ? ((x < mid) === (active === 'left') ? TAB : OFF) : null

describe('warm', () => {
  it('takes the active tab brown and rejects the inactive gray', () => {
    expect(warm(40, 21, 11)).toBe(true)
    expect(warm(15, 17, 17)).toBe(false)
  })

  it('rejects the red weapon backgrounds and the gold rarity backgrounds of the stash', () => {
    expect(warm(32, 9, 15)).toBe(false)
    expect(warm(45, 36, 17)).toBe(false)
  })
})

describe('vendorTab', () => {
  it('sees Purchase when the left tab above the grid is active', () => {
    expect(vendorTab(image(bar('left')), G)).toBe('purchase')
  })

  it('sees Sell when the right tab is active', () => {
    expect(vendorTab(image(bar('right')), G)).toBe('sell')
  })

  it('sees nothing without the tab bar (stash, loot, inventory)', () => {
    expect(vendorTab(image(() => null), G)).toBeNull()
  })

  it('sees nothing when the whole width above the grid is warm (an item row, not a tab)', () => {
    expect(vendorTab(image((x, y) => (inBar(y) ? TAB : null)), G)).toBeNull()
  })

  it('ignores a warm stripe of a single line', () => {
    expect(vendorTab(image((x, y) => (y === 130 && x < mid ? TAB : null)), G)).toBeNull()
  })

  it('finds the bar right above the grid when there is no header row', () => {
    const g = { ...G, y0: 150 }
    expect(vendorTab(image((x, y) => (y >= 119 && y < 147 && x >= g.x0 + 35 && x < mid ? TAB : null)), g)).toBe('purchase')
  })

  it('finds the bar with a chat line under it and the first row scrolled out (recording 2026-11-14-015044)', () => {
    // a linha "<jogador> spent N Koen..." empurra o grid ~36 px para baixo, e a rolagem esconde quase toda a primeira
    // linha: o grid lido começa na primeira linha inteira, até ~2,6 células abaixo da barra
    expect(vendorTab(image(bar('left')), { ...G, y0: 190 + 36 + 60 })).toBe('purchase')
  })
})

describe('right half only', () => {
  it('reads the same tab from a crop that starts at x0', () => {
    // o worker lê só a metade direita da tela: o recorte diz onde começa
    const full = image(bar('left'))
    const x0 = W / 2
    const w = W - x0
    const data = new Uint8ClampedArray(w * H * 4)
    for (let y = 0; y < H; y++) data.set(full.data.subarray((y * W + x0) * 4, (y * W + W) * 4), y * w * 4)
    expect(vendorTab({ w, h: H, data, x0 }, G)).toBe('purchase')
  })
})

describe('image filters (NVIDIA Freestyle)', () => {
  // a barra com as cores passadas por um filtro: o fundo também muda
  const filtered = (f: (c: number[]) => number[], active: 'left' | 'right' = 'left') =>
    image((x, y) => f(bar(active)(x, y) ?? [8, 8, 8]))
  const add = (k: number) => (c: number[]) => c.map((v) => Math.min(255, v + k))
  const grayOf = (c: number[]) => {
    const l = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2])
    return [l, l, l]
  }

  it('finds Purchase and Sell by the brighter and warmer half when brightness takes the tab out of its color', () => {
    expect(warm(...(add(40)(TAB) as [number, number, number]))).toBe(false)
    expect(vendorTab(filtered(add(40)), G)).toBe('purchase')
    expect(vendorTab(filtered(add(40), 'right'), G)).toBe('sell')
  })

  it('finds Purchase in black and white by the brighter half', () => {
    expect(vendorTab(filtered(grayOf), G)).toBe('purchase')
  })

  it('finds Purchase when the text of the tab breaks the strip in the middle', () => {
    const text = (x: number, y: number) => (y >= 128 && y < 138 && x >= G.x0 + 100 && x < G.x0 + 230 && (x >> 2) % 2 === 0 ? [120, 70, 50] : null)
    expect(vendorTab(image((x, y) => add(40)(text(x, y) ?? bar('left')(x, y) ?? [8, 8, 8])), G)).toBe('purchase')
  })

  it('sees nothing in a header that is warm across both halves (loot "Nearby Items")', () => {
    const header = (x: number, y: number) => (inBar(y) && x >= G.x0 + 35 && x < G.x0 + G.cols * G.pitch - 35 ? (x < mid ? [52, 30, 20] : [40, 22, 14]) : null)
    expect(relativeTab(image(header), G)).toBeNull()
  })

  it('sees nothing over a grid that is not 9 columns wide (stash)', () => {
    expect(relativeTab(filtered(add(40)), { ...G, cols: 10 })).toBeNull()
  })

  it('sees nothing when the brighter rows are taller than a tab (an item row)', () => {
    const tall = (x: number, y: number) => (y >= 100 && y < 170 && x >= G.x0 + 35 && x < G.x0 + G.cols * G.pitch - 35 ? (x < mid ? [60, 41, 31] : [35, 37, 37]) : null)
    expect(relativeTab(image(tall), G)).toBeNull()
  })
})
