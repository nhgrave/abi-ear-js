import { describe, expect, it } from 'vitest'
import { accepts, backgroundTint, boxImage, rarityOf, identify, iconImage, iconScore, ICON_FILL, joinOutlined, mergeRevealedPieces, outlinedRevealed, revealedBoxes, SIG_CELL, type BoxImage, type IconSource } from './revealed'
import { rgbaToGray, type Gray } from './image'
import type { BoxRect, GridGeometry, GridScan } from './types'
import type { Rgba } from './vendor-tab'

const GEOM: GridGeometry = { x0: 10, y0: 10, pitch: 64, cols: 3, rows: 2 }
const BG_NORMAL: [number, number, number] = [15, 17, 17]
const BG_PURPLE: [number, number, number] = [29, 21, 42] // caixa revelada de raridade roxa (gravação 2026-11-07-160851)

/** Ícone de teste w x h: formas coloridas sorteadas pela semente, fundo transparente. */
function icon(seed: number, w: number, h: number): IconSource {
  let s = seed
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const data = new Uint8ClampedArray(w * h * 4)
  for (let k = 0; k < 6; k++) {
    const [cx, cy, r] = [rnd() * w, rnd() * h, 4 + rnd() * (w / 4)]
    const color = [rnd() * 255, rnd() * 255, rnd() * 255]
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue
      const i = (y * w + x) * 4
      data.set([color[0], color[1], color[2], 255], i)
    }
  }
  return { w, h, data }
}

/** Tela com uma caixa em (0,0) de w x h células: fundo da cor dada e, se houver, o ícone desenhado como o jogo faz
 * (80% da caixa, centralizado), com um pouco de ruído. */
function screen(box: BoxRect, bg: [number, number, number], ic: IconSource | null, x0 = 0): Rgba {
  const W = 220
  const H = 150
  const data = new Uint8ClampedArray(W * H * 4)
  let s = 99
  const noise = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 6
  const bw = box.w * GEOM.pitch
  const bh = box.h * GEOM.pitch
  const k = Math.min((ICON_FILL * bw) / (ic?.w ?? 1), (ICON_FILL * bh) / (ic?.h ?? 1))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let px = [0, 0, 0]
    const bx = x - GEOM.x0
    const by = y - GEOM.y0
    if (bx >= 0 && by >= 0 && bx < bw && by < bh) {
      px = [...bg]
      if (ic) {
        const ix = Math.floor((bx - (bw - ic.w * k) / 2) / k)
        const iy = Math.floor((by - (bh - ic.h * k) / 2) / k)
        if (ix >= 0 && iy >= 0 && ix < ic.w && iy < ic.h && ic.data[(iy * ic.w + ix) * 4 + 3] > 128) {
          const i = (iy * ic.w + ix) * 4
          px = [ic.data[i], ic.data[i + 1], ic.data[i + 2]]
        }
      }
    }
    const o = (y * W + x) * 4
    data.set([px[0] + noise(), px[1] + noise(), px[2] + noise(), 255], o)
  }
  if (!x0) return { w: W, h: H, data }
  // só a parte da direita, a partir de x0 (como o worker lê a metade direita da tela)
  const half = new Uint8ClampedArray((W - x0) * H * 4)
  for (let y = 0; y < H; y++) half.set(data.subarray((y * W + x0) * 4, (y * W + W) * 4), y * (W - x0) * 4)
  return { w: W - x0, h: H, data: half, x0 }
}

const BOX: BoxRect = { col: 0, row: 0, w: 2, h: 1, clipped: false }
const JACK = icon(1, 64, 32)
const BOTTLE = icon(2, 64, 32)
const CABLE = icon(3, 64, 32)

describe('revealed box', () => {
  it('has a colored background (the rarity), a common box a gray one', () => {
    expect(backgroundTint(screen(BOX, BG_PURPLE, JACK), GEOM, BOX)).toBeGreaterThanOrEqual(15)
    expect(backgroundTint(screen(BOX, BG_NORMAL, null), GEOM, BOX)).toBeLessThan(5)
  })

  it('resamples the box to SIG_CELL px per cell', () => {
    const img = boxImage(screen(BOX, BG_PURPLE, JACK), GEOM, BOX)
    expect([img.w, img.h, img.rgba.length]).toEqual([2 * SIG_CELL, SIG_CELL, 2 * SIG_CELL * SIG_CELL * 4])
  })

  it('scores the icon drawn in the box far above the other icons', () => {
    const img = boxImage(screen(BOX, BG_PURPLE, JACK), GEOM, BOX)
    expect(iconScore(img, iconImage(JACK, 2, 1))).toBeGreaterThan(0.8)
    expect(iconScore(img, iconImage(BOTTLE, 2, 1))).toBeLessThan(0.5)
  })

  it('identifies the item among the candidates', () => {
    const img = boxImage(screen(BOX, BG_PURPLE, JACK), GEOM, BOX)
    const icons = [BOTTLE, JACK, CABLE].map((ic, k) => ({ itemId: 100 + k, image: iconImage(ic, 2, 1) }))
    expect(identify(img, icons)).toMatchObject({ itemId: 101 })
  })

  it('reads the same from the right half of the screen (the worker reads from x0)', () => {
    const img = boxImage(screen(BOX, BG_PURPLE, JACK, 5), GEOM, BOX)
    expect(identify(img, [JACK, BOTTLE].map((ic, k) => ({ itemId: k, image: iconImage(ic, 2, 1) })))).toMatchObject({ itemId: 0 })
  })

  it('identifies nothing when no candidate fits (the item is not in the list) or two fit alike', () => {
    const img = boxImage(screen(BOX, BG_PURPLE, JACK), GEOM, BOX)
    expect(identify(img, [BOTTLE, CABLE].map((ic, k) => ({ itemId: k, image: iconImage(ic, 2, 1) })))).toBeNull()
    expect(identify(img, [JACK, JACK].map((ic, k) => ({ itemId: k, image: iconImage(ic, 2, 1) })))).toBeNull()
  })

  it('keeps the icon proportion inside the box (a square icon in a 2x1 box)', () => {
    const square = icon(4, 64, 64)
    const img = boxImage(screen(BOX, BG_PURPLE, square), GEOM, BOX)
    expect(iconScore(img, iconImage(square, 2, 1))).toBeGreaterThan(0.8)
  })
})

describe('revealedBoxes', () => {
  it('takes the whole boxes with something bright below the label (lit) on a colored background', () => {
    const revealed = screen(BOX, BG_PURPLE, JACK)
    const common = screen(BOX, BG_NORMAL, JACK) // texto claro de um tooltip por cima de uma caixa comum
    const lit: BoxRect = { ...BOX, lit: true }
    expect(revealedBoxes(revealed, GEOM, [lit]).map((r) => [r.col, r.row, r.w, r.h])).toEqual([[0, 0, 2, 1]])
    expect(revealedBoxes(revealed, GEOM, [lit])[0].image.w).toBe(2 * SIG_CELL)
    expect(revealedBoxes(common, GEOM, [lit])).toEqual([])
    expect(revealedBoxes(revealed, GEOM, [BOX])).toEqual([]) // sem nada claro abaixo do rótulo: não há imagem
    expect(revealedBoxes(revealed, GEOM, [{ ...lit, clipped: true }])).toEqual([])
  })
})

describe('mergeRevealedPieces', () => {
  // gravação 2026-11-29-190317: o cilindro do Mutant Heart Sample cria divisórias falsas e a 2x3 revelada sai em
  // 2x1 (com o rótulo) + 1x1 + 1x1 + 2x1, sem categoria nos pedaços de baixo
  const TALL: BoxRect = { col: 0, row: 0, w: 2, h: 2, clipped: false }
  const pieces = (): BoxRect[] => [
    { col: 0, row: 0, w: 2, h: 1, clipped: false, lit: true },
    { col: 0, row: 1, w: 1, h: 1, clipped: false, lit: true },
    { col: 1, row: 1, w: 1, h: 1, clipped: false },
  ]
  const shape = (bs: BoxRect[]) => bs.map((b) => [b.col, b.row, b.w, b.h])
  const labels = (top: string | null, rest: string | null = null) => (b: BoxRect) => (b.row === 0 ? top : rest)

  it('joins the pieces of a revealed box under its label into the whole box', () => {
    const img = screen(TALL, BG_PURPLE, icon(4, 64, 64))
    const merged = mergeRevealedPieces(img, GEOM, pieces(), labels('Uncommon Mystery Cargo'))
    expect(shape(merged)).toEqual([[0, 0, 2, 2]])
    expect(merged[0].lit).toBe(true)
  })

  it('keeps the pieces when the top one has no category (the label is above the screen: the box is cut)', () => {
    // 190317: com a caixa cortada pelo alto da tela, os pedaços de baixo viravam uma 2x2 inteira, falsa
    const img = screen(TALL, BG_PURPLE, icon(4, 64, 64))
    expect(shape(mergeRevealedPieces(img, GEOM, pieces(), labels(null)))).toEqual(shape(pieces()))
  })

  it('keeps a piece with a category of its own (another box)', () => {
    const img = screen(TALL, BG_PURPLE, icon(4, 64, 64))
    expect(shape(mergeRevealedPieces(img, GEOM, pieces(), labels('Uncommon Mystery Cargo', 'Tools')))).toEqual(shape(pieces()))
  })

  it('keeps the pieces on a gray background (a common box)', () => {
    const img = screen(TALL, BG_NORMAL, icon(4, 64, 64))
    expect(shape(mergeRevealedPieces(img, GEOM, pieces(), labels('Uncommon Mystery Cargo')))).toEqual(shape(pieces()))
  })

  it('keeps the pieces below a revealed box that ends above them (no color at the corners of the whole)', () => {
    const img = screen(BOX, BG_PURPLE, JACK) // só a 2x1 de cima é revelada
    const below: BoxRect[] = [{ ...BOX, lit: true }, { col: 0, row: 1, w: 1, h: 1, clipped: false }, { col: 1, row: 1, w: 1, h: 1, clipped: false }]
    expect(shape(mergeRevealedPieces(img, GEOM, below, labels('Tools')))).toEqual(shape(below))
  })
})


describe('outlinedRevealed', () => {
  // gravação 2026-12-20-190538: dentro da caixa revelada o jogo desenha as divisórias de cada célula, fracas (cinza
  // ~60, como as divisórias entre caixas comuns), e em volta dela um contorno claro (~125). A imagem do item apaga
  // parte das divisórias internas: a 3x2 do rolo e a 2x3 da ferramenta saíam em pedaços em L, incertos
  const G: GridGeometry = { x0: 10, y0: 10, pitch: 64, cols: 6, rows: 3 }
  const REVEALED: BoxRect = { col: 1, row: 0, w: 3, h: 2, clipped: false }
  const GOLD: [number, number, number] = [52, 36, 12]
  const GRAY: [number, number, number] = [31, 31, 31]

  type Opts = { tint?: [number, number, number]; outline?: boolean; cover?: [number, number, number, number] }
  /** Grade 6x3 com divisórias fracas em toda célula; a caixa revelada com fundo colorido, contorno claro e uma imagem
   * clara no meio que apaga as divisórias internas por onde passa. `cover`: um retângulo escuro por cima (tooltip). */
  function frame({ tint = GOLD, outline = true, cover }: Opts = {}): { gray: Gray; img: Rgba } {
    const W = 420
    const H = 220
    const data = new Uint8ClampedArray(W * H * 4)
    const p = G.pitch
    const [bx0, by0] = [G.x0 + REVEALED.col * p, G.y0 + REVEALED.row * p]
    const [bx1, by1] = [bx0 + REVEALED.w * p, by0 + REVEALED.h * p]
    const onLine = (v: number, o: number) => Math.abs((((v - o) % p) + p) % p) < 1.5 || Math.abs((((v - o) % p) + p) % p - p) < 1.5
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inGrid = x >= G.x0 && y >= G.y0 && x <= G.x0 + G.cols * p && y <= G.y0 + G.rows * p
      const inBox = x >= bx0 && x <= bx1 && y >= by0 && y <= by1
      let px: number[] = inBox ? [...tint] : [...GRAY]
      if (inGrid && (onLine(x, G.x0) || onLine(y, G.y0))) px = [60, 60, 60]
      const edge = inBox && (Math.abs(x - bx0) < 1.5 || Math.abs(x - bx1) < 1.5 || Math.abs(y - by0) < 1.5 || Math.abs(y - by1) < 1.5)
      if (outline && edge) px = [125, 125, 125]
      // a imagem do item: elipse clara no centro, 80% da caixa
      const [cx, cy, rx, ry] = [(bx0 + bx1) / 2, (by0 + by1) / 2, 0.4 * (bx1 - bx0), 0.4 * (by1 - by0)]
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1) px = [200, 180, 150]
      if (cover && x >= cover[0] && y >= cover[1] && x < cover[2] && y < cover[3]) px = [8, 8, 8]
      data.set([px[0], px[1], px[2], 255], (y * W + x) * 4)
    }
    return { gray: rgbaToGray(data, W, H), img: { w: W, h: H, data } }
  }
  const shape = (bs: BoxRect[]) => bs.map((b) => [b.col, b.row, b.w, b.h])

  it('finds the revealed box by its bright outline, whatever the faint lines inside it say', () => {
    const { gray, img } = frame()
    expect(shape(outlinedRevealed(gray, img, G))).toEqual([[1, 0, 3, 2]])
  })

  it('finds nothing on a gray background (a common box with a bright border) or without the outline', () => {
    expect(outlinedRevealed(frame({ tint: GRAY }).gray, frame({ tint: GRAY }).img, G)).toEqual([])
    expect(outlinedRevealed(frame({ outline: false }).gray, frame({ outline: false }).img, G)).toEqual([])
  })

  it('finds nothing when something covers part of the outline (a tooltip)', () => {
    const { gray, img } = frame({ cover: [180, 40, 300, 120] })
    expect(outlinedRevealed(gray, img, G)).toEqual([])
  })

  it('replaces the pieces and uncertain cells inside the outline by the whole box, lit', () => {
    const pieces: BoxRect[] = [
      { col: 0, row: 0, w: 1, h: 2, clipped: false },
      { col: 1, row: 1, w: 1, h: 1, clipped: false },
      { col: 3, row: 0, w: 1, h: 1, clipped: false, lit: true },
      { col: 4, row: 0, w: 2, h: 2, clipped: false },
    ]
    const scan: GridScan = { geometry: G, boxes: pieces, uncertain: new Set(['1,0', '2,0', '2,1', '3,1']), overlays: [] }
    const joined = joinOutlined(scan, [REVEALED])
    expect(shape(joined.boxes)).toEqual([[0, 0, 1, 2], [1, 0, 3, 2], [4, 0, 2, 2]])
    expect(joined.boxes.find((b) => b.col === 1)?.lit).toBe(true)
    expect([...joined.uncertain]).toEqual([])
  })

  it('keeps the scan when a box crosses the outline (the read is not a revealed box)', () => {
    const crossing: BoxRect[] = [{ col: 3, row: 0, w: 2, h: 1, clipped: false }]
    const scan: GridScan = { geometry: G, boxes: crossing, uncertain: new Set(), overlays: [] }
    expect(shape(joinOutlined(scan, [REVEALED]).boxes)).toEqual([[3, 0, 2, 1]])
  })

  it('keeps the scan when a tooltip lies over the box', () => {
    const scan: GridScan = { geometry: G, boxes: [], uncertain: new Set(['1,0']), overlays: [[150, 60, 260, 120]] }
    expect(joinOutlined(scan, [REVEALED])).toBe(scan)
  })
})

describe('rarityOf', () => {
  it('reads the rarity from the background colors measured in the recordings', () => {
    for (const c of [[44, 30, 8], [38, 24, 9], [45, 28, 6], [48, 38, 25], [43, 29, 8]] as const) expect(rarityOf(c)).toBe(5)
    for (const c of [[29, 21, 42], [23, 18, 34], [27, 20, 39], [28, 21, 42]] as const) expect(rarityOf(c)).toBe(4)
  })

  it('says nothing about colors it does not know (gray, washed out by a tooltip or the cursor)', () => {
    for (const c of [[15, 17, 17], [64, 53, 44], [49, 43, 31], [57, 48, 35]] as const) expect(rarityOf(c)).toBeNull()
  })
})

describe('accepts', () => {
  it('a high score with some margin, or a lower score with a wide margin', () => {
    expect(accepts(0.91, 0.26)).toBe(true) // Car Battery
    expect(accepts(0.46, 0.21)).toBe(true) // Hydraulic Expander: ícone da base diferente do jogo
    expect(accepts(0.58, 0.52)).toBe(false) // Gold Cube contra Gold Phone: parecidos demais
    expect(accepts(0.28, 0.25)).toBe(false) // revelada só a qualidade (sem item à mostra)
    expect(accepts(0.38, 0.1)).toBe(false) // nota baixa demais mesmo com folga
  })
})

describe('identify with a lower score', () => {
  // padrões independentes: a caixa é a soma de 4, e cada um bate ~0,5 com ela (1/√4)
  const SIZE = 48 * 48
  const pattern = (seed: number) => {
    let x = seed
    return Float64Array.from({ length: SIZE }, () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 2 ** 32) - 0.5)
  }
  const image = (v: Float64Array): BoxImage => {
    const rgba = new Uint8ClampedArray(SIZE * 4)
    v.forEach((g, i) => rgba.set([128 + g * 60, 128 + g * 60, 128 + g * 60, 255], i * 4))
    return { w: 48, h: 48, rgba }
  }
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(pattern)
  const box = image(a.map((v, i) => v + b[i] + c[i] + d[i]))

  it('a lone candidate needs the wide margin over the other items of the size too', () => {
    const only = [{ itemId: 1, image: image(a) }]
    expect(identify(box, only)).toMatchObject({ itemId: 1 }) // sem rivais: o segundo é 0
    expect(identify(box, only, () => [image(e)])).toMatchObject({ itemId: 1 }) // rival que não se parece
    expect(identify(box, only, () => [image(b)])).toBeNull() // rival tão parecido quanto
    expect(identify(box, only, () => null)).toBeNull() // ícones dos rivais carregando
  })
})
