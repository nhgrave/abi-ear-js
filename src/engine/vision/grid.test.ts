import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectGrid, extractBoxes, findOverlays, openHorizontal, openVertical, scan, tooltipsNear, type GridGeometry, type GridScan } from './grid'
import { fixturePath, hasFixtures, readGray, readJson } from '../../test-utils/fixtures'

type GoldenScan = {
  geometry: GridGeometry
  boxes: [number, number, number, number, boolean][]
  uncertain: [number, number][]
  overlays: [number, number, number, number][]
} | null
type Golden = { w: number; h: number; full: GoldenScan; right: GoldenScan }

const FRAMES = hasFixtures('frames')
  ? readdirSync(fixturePath('frames')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
  : []

// "caixas" que a versão em Python lia em áreas vazias (células sem rótulo, com o fundo transparente deixando ver o
// personagem atrás do painel). Quase todas têm tamanho impossível para um item; a 2x2 do vanish_before é a que a
// página mostrava como caixa a descobrir. A varredura daqui exige rótulo e não as lê
const READ_IN_EMPTY_CELLS: Record<string, string[]> = {
  live_revealed_tooltip: ['0,9,9,1,true'],
  live_tooltip_right: ['4,9,5,1,true'],
  live_vendor_backpack: ['2,0,6,4,false'],
  reflow_after: ['4,9,5,1,true'],
  reflow_before: ['0,9,4,2,true'],
  frame_22_5: ['0,3,4,3,false'], // junção sob a dica "R Rotate": aqui vira células incertas
  vanish_before: ['6,0,4,4,true', '7,7,2,2,true'],
}

function expectSameScan(got: GridScan | null, want: GoldenScan, ignore: string[] = []) {
  expect(got === null).toBe(want === null)
  if (got === null || want === null) return
  // as células dessas "caixas" podem vir incertas daqui (algo por cima) ou ficar de fora (vazias)
  const ignoredCells = new Set(
    want.boxes.filter((b) => ignore.includes(b.join(','))).flatMap(([c, r, w, h]) => Array.from({ length: w * h }, (_, i) => `${c + (i % w)},${r + Math.floor(i / w)}`)),
  )
  got = { ...got, uncertain: new Set([...got.uncertain].filter((k) => !ignoredCells.has(k))) }
  want = { ...want, boxes: want.boxes.filter((b) => !ignore.includes(b.join(','))) }
  const g = got.geometry
  const w = want.geometry
  expect(Math.abs(g.x0 - w.x0)).toBeLessThanOrEqual(1)
  expect(Math.abs(g.y0 - w.y0)).toBeLessThanOrEqual(1)
  expect(Math.abs(g.pitch - w.pitch)).toBeLessThanOrEqual(1)
  expect([g.cols, g.rows]).toEqual([w.cols, w.rows])
  const boxes = (bs: [number, number, number, number, boolean][]) => bs.map((b) => b.join(',')).sort()
  expect(boxes(got.boxes.map((b) => [b.col, b.row, b.w, b.h, b.clipped]))).toEqual(boxes(want.boxes))
  expect([...got.uncertain].sort()).toEqual(want.uncertain.map(([c, r]) => `${c},${r}`).sort())
  expect(got.overlays.length).toBe(want.overlays.length)
  got.overlays.forEach((o, i) => o.forEach((v, j) => expect(Math.abs(v - want.overlays[i][j])).toBeLessThanOrEqual(1)))
}

describe.skipIf(FRAMES.length === 0)('scan matches the python golden on every fixture frame (full and right half)', () => {
  for (const name of FRAMES) {
    it(name, () => {
      const golden = readJson<Golden>(fixturePath('frames', `${name}.json`))
      const gray = readGray(name)
      const ignore = READ_IN_EMPTY_CELLS[name] ?? []
      expectSameScan(scan(gray), golden.full, ignore)
      const half = Math.floor(golden.w / 2)
      expectSameScan(scan(gray, [half, 0, golden.w - half, golden.h]), golden.right, ignore)
    })
  }
})

describe.skipIf(!hasFixtures('frames', 'live_vendor_backpack.json'))('with the vendor frame', () => {
  it('scan with the vendor hint keeps the hinted grid', () => {
    const golden = readJson<Golden>(fixturePath('frames', 'live_vendor_backpack.json'))
    const hint = golden.right!.geometry
    const found = scan(readGray('live_vendor_backpack'), null, hint)
    expect(found).not.toBeNull()
    expect(Math.abs(found!.geometry.x0 - hint.x0)).toBeLessThanOrEqual(1)
    expect(Math.abs(found!.geometry.y0 - hint.y0)).toBeLessThanOrEqual(1)
    expect(Math.abs(found!.geometry.pitch - hint.pitch)).toBeLessThanOrEqual(1)
    expect([found!.geometry.cols, found!.geometry.rows]).toEqual([hint.cols, hint.rows])
  })

  it.skipIf(!!process.env.CI)('scans a 1080p frame in under 150 ms', () => {
    const gray = readGray('live_vendor_backpack')
    scan(gray) // aquece o JIT
    const t0 = performance.now()
    scan(gray)
    expect(performance.now() - t0).toBeLessThan(150)
  })
})

describe('tooltip cut by the right edge of the screen', () => {
  // perto da borda direita da tela o canto de baixo do tooltip fica cortado (com a seta do cursor sobre a cantoneira
  // de cima, ver o describe abaixo)
  const geom: GridGeometry = { x0: 100, y0: 100, pitch: 64, cols: 9, rows: 6 }
  const frame = () => {
    const w = 760
    const h = 600
    const data = new Uint8Array(w * h).fill(20)
    const set = (x: number, y: number, v: number) => x >= 0 && x < w && y >= 0 && y < h && (data[y * w + x] = v)
    for (let y = 200; y < 292; y++) for (let x = 560; x < 800; x++) set(x, y, 3) // fundo do tooltip, até além da tela
    for (let x = 560; x < 800; x++) set(x, 200, 150) // borda de cima
    for (let y = 200; y < 292; y++) set(560, y, 150) // borda esquerda
    for (let x = 560; x < 800; x++) set(x, 291, 150) // borda de baixo
    for (let y = 210; y < 230; y++) for (let x = 580; x < 640; x += 3) set(x, y, 200) // texto
    return { w, h, data }
  }

  it('is found from its top-left corner', () => {
    expect(findOverlays(frame(), geom)).toHaveLength(1)
  })

  it('a wide one, beyond the typical width, is found from its two left corners', () => {
    // borda esquerda em x≈1690 em 1080p: a largura típica (TOOLTIP_W) não chega à borda da tela
    const w = 820
    const h = 600
    const data = new Uint8Array(w * h).fill(20)
    for (let y = 200; y < 292; y++) for (let x = 560; x < w; x++) data[y * w + x] = 3
    for (let x = 560; x < w; x++) data[200 * w + x] = data[291 * w + x] = 150
    for (let y = 200; y < 292; y++) data[y * w + 560] = 150
    for (let y = 210; y < 230; y++) for (let x = 580; x < 640; x += 3) data[y * w + x] = 200
    expect(findOverlays({ w, h, data }, geom)).toEqual([[560, 200, w, 291]])
  })
})

describe('tooltip with the cursor arrow over its top-left corner', () => {
  // gravação 2026-11-14-015044, 04:51:55: a seta do cursor, com o contorno escuro, apaga o canto de cima à esquerda
  // do tooltip; os outros três cantos estão à mostra
  const geom: GridGeometry = { x0: 100, y0: 100, pitch: 64, cols: 9, rows: 6 }
  const frame = (hideCorner: boolean) => {
    const w = 900
    const h = 600
    const data = new Uint8Array(w * h).fill(20)
    for (let y = 200; y < 290; y++) for (let x = 400; x < 560; x++) data[y * w + x] = 3
    for (let x = 400; x < 560; x++) data[200 * w + x] = data[289 * w + x] = 150
    for (let y = 200; y < 290; y++) data[y * w + 400] = data[y * w + 559] = 150
    for (let y = 212; y < 228; y++) for (let x = 420; x < 520; x += 3) data[y * w + x] = 200 // texto
    if (hideCorner) for (let y = 195; y < 215; y++) for (let x = 395; x < 415; x++) data[y * w + x] = x - 395 + (y - 195) < 22 ? 0 : data[y * w + x]
    return { w, h, data }
  }

  it('is found from the other three corners', () => {
    expect(findOverlays(frame(false), geom)).toEqual([[400, 200, 559, 289]])
    expect(findOverlays(frame(true), geom)).toEqual([[400, 200, 559, 289]])
  })

  it('takes the nearest bottom-left corner, not a stray one further left on the same row', () => {
    // gravação 2026-12-20-190538: um canto do personagem atrás do painel, na linha de baixo do tooltip
    const f = frame(true)
    for (let x = 300; x < 320; x++) f.data[289 * f.w + x] = 150
    for (let y = 270; y < 290; y++) f.data[y * f.w + 300] = 150
    expect(findOverlays(f, geom)).toEqual([[400, 200, 559, 289]])
  })

  it('a revealed box outline (bright frame, colored inside) is not a tooltip', () => {
    const f = frame(true)
    for (let y = 201; y < 289; y++) for (let x = 401; x < 559; x++) f.data[y * f.w + x] = 30 // fundo da raridade, não preto
    expect(findOverlays(f, geom)).toEqual([])
  })
})

describe('empty cell with the character showing through', () => {
  // gravação 2026-11-07-160851: o painel do vendedor é transparente e o braço do personagem, por trás, deixa a
  // célula vazia com textura (desvio ~14, cinza até ~62). Sem rótulo claro, não é caixa
  const geom: GridGeometry = { x0: 10, y0: 10, pitch: 64, cols: 3, rows: 1 }
  const frame = () => {
    const w = 220
    const h = 90
    const data = new Uint8Array(w * h).fill(3)
    const fill = (x: number, y: number, fw: number, fh: number, v: number) => {
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) data[yy * w + xx] = v
    }
    fill(11, 11, 63, 63, 20) // caixa em (0,0): fundo
    fill(30, 35, 26, 20, 44) // ícone
    for (let x = 14; x < 50; x += 3) fill(x, 14, 2, 9, 200) // rótulo
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    for (let y = 20; y < 66; y++) for (let x = 80; x < 130; x++) data[y * w + x] = Math.round(rnd() * 60) // braço, célula (1,0)
    for (let c = 0; c <= 3; c++) fill(10 + c * 64, 10, 1, 65, 60) // divisórias
    fill(10, 10, 193, 1, 60)
    fill(10, 74, 193, 1, 60)
    return { w, h, data }
  }

  it('is not read as a box, while the labelled box next to it is', () => {
    expect(extractBoxes(frame(), geom).boxes.map((b) => [b.col, b.row, b.w, b.h])).toEqual([[0, 0, 1, 1]])
  })

  it('is not read as a box when only the drag hint ("R Girar") shows text in it: the cell is uncertain', () => {
    // gravação 2026-11-07-192442: arrastando uma caixa, o jogo mostra a dica perto do cursor, no meio da célula
    const f = frame()
    for (let y = 30; y < 40; y++) for (let x = 90; x < 125; x += 2) f.data[y * f.w + x] = 230
    const scan = extractBoxes(f, geom)
    expect(scan.boxes.map((b) => [b.col, b.row])).toEqual([[0, 0]])
    expect([...scan.uncertain]).toEqual(['1,0'])
  })

  it('marks a box with bright text below its label (a tooltip over it, or a revealed item)', () => {
    const f = frame()
    expect(extractBoxes(f, geom).boxes[0].lit).toBeUndefined() // o ícone do baú (~44) não acende
    for (let y = 52; y < 62; y++) for (let x = 14; x < 70; x += 2) f.data[y * f.w + x] = 220 // "Adicionar ao Carrinho"
    expect(extractBoxes(f, geom).boxes[0].lit).toBe(true)
  })
})

describe('box whose quality the game revealed', () => {
  // gravação 2026-11-08-155416: "Qualidade de 2 carga(s) misteriosa(s) revelada para você" pinta o fundo da caixa
  // com a cor da raridade (roxo, cinza ~21) e a divisória entre as células dela aparece fraca por cima (~37–44); a
  // borda da caixa fica clara (~135) e as bordas comuns entre caixas, ~60–67
  const geom: GridGeometry = { x0: 10, y0: 10, pitch: 64, cols: 2, rows: 2 }
  const frame = () => {
    const w = 160
    const h = 160
    const data = new Uint8Array(w * h).fill(3)
    const fill = (x: number, y: number, fw: number, fh: number, v: number) => {
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) data[yy * w + xx] = v
    }
    fill(11, 11, 63, 127, 21) // caixa 1x2 em (0,0), fundo roxo
    fill(30, 60, 26, 30, 39) // ícone do baú, no meio da caixa, sobre a divisória
    fill(11, 74, 63, 1, 44) // divisória interna aparecendo pelo fundo
    for (let x = 14; x < 50; x += 3) fill(x, 14, 2, 9, 200) // rótulo
    fill(75, 11, 63, 127, 20) // caixa 1x2 comum em (1,0)
    for (let x = 78; x < 114; x += 3) fill(x, 14, 2, 9, 200)
    fill(10, 10, 129, 1, 62) // bordas comuns
    fill(10, 138, 129, 1, 62)
    fill(138, 10, 1, 129, 62)
    fill(10, 10, 1, 129, 135) // borda clara da revelada
    fill(74, 10, 1, 129, 135)
    fill(10, 10, 65, 1, 135)
    fill(10, 138, 65, 1, 135)
    return { w, h, data }
  }

  it('is one box, not split at the faint cell line inside it', () => {
    expect(extractBoxes(frame(), geom).boxes.map((b) => [b.col, b.row, b.w, b.h])).toEqual([[0, 0, 1, 2], [1, 0, 1, 2]])
  })
})

describe('morphological opening by runs', () => {
  // definição direta (cv2.morphologyEx MORPH_OPEN, retângulo 1×n, âncora n//2, borda que não conta)
  const naive = (src: Uint8Array, w: number, h: number, n: number, horizontal: boolean): Uint8Array => {
    const a = n >> 1
    const [len, count] = horizontal ? [w, h] : [h, w]
    const at = (k: number, i: number) => (horizontal ? k * w + i : i * w + k)
    const ero = new Uint8Array(w * h)
    const dst = new Uint8Array(w * h)
    for (let k = 0; k < count; k++) {
      for (let i = 0; i < len; i++) {
        let all = true
        for (let j = Math.max(0, i - a); j < Math.min(len, i - a + n); j++) all &&= !!src[at(k, j)]
        ero[at(k, i)] = all ? 1 : 0
      }
      for (let i = 0; i < len; i++) {
        let any = false
        for (let j = Math.max(0, i - a); j < Math.min(len, i - a + n); j++) any ||= !!ero[at(k, j)]
        dst[at(k, i)] = any ? 1 : 0
      }
    }
    return dst
  }

  it('matches the direct definition on random masks', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    for (let trial = 0; trial < 40; trial++) {
      const w = 5 + Math.floor(rand() * 30)
      const h = 5 + Math.floor(rand() * 30)
      const n = 1 + Math.floor(rand() * 9)
      const density = rand()
      const src = Uint8Array.from({ length: w * h }, () => (rand() < density ? 1 : 0))
      expect(openHorizontal(src, w, h, n)).toEqual(naive(src, w, h, n, true))
      expect(openVertical(src, w, h, n)).toEqual(naive(src, w, h, n, false))
    }
  })
})

describe.skipIf(FRAMES.length === 0)('tooltips next to the cursor (frames between the scans)', () => {
  // o tooltip nasce junto da ponta da seta (3 px acima dele, ~50 px para dentro): procurar só ali acha o mesmo
  // tooltip que a varredura inteira
  const withTooltip = FRAMES.map((name) => ({ name, golden: readJson<Golden>(fixturePath('frames', `${name}.json`)) })).filter(
    ({ golden }) => golden.full !== null && golden.full.overlays.length > 0,
  )
  it('has fixture frames with a tooltip', () => expect(withTooltip.length).toBeGreaterThan(0))
  for (const { name, golden } of withTooltip) {
    it(name, () => {
      const gray = readGray(name)
      const geom = golden.full!.geometry
      for (const [xa, ya, xb, yb] of golden.full!.overlays) {
        const near = tooltipsNear(gray, geom, xa + 50, ya - 3)
        expect(near.some((r) => Math.abs(r[0] - xa) <= 1 && Math.abs(r[1] - ya) <= 1 && Math.abs(r[2] - xb) <= 1 && Math.abs(r[3] - yb) <= 1)).toBe(true)
      }
    })
  }
  it('finds nothing far from the tooltip', () => {
    const { name, golden } = withTooltip[0]!
    const geom = golden.full!.geometry
    const [xa, ya] = golden.full!.overlays[0]!
    expect(tooltipsNear(readGray(name), geom, xa - 4 * geom.pitch, ya - 4 * geom.pitch)).toEqual([])
  })
})

describe('stock of 2-wide boxes at even columns', () => {
  // gravação 2026-11-29-211510: quase todo vão entre linhas mede 2 células (dentro de uma caixa não há divisória), e a
  // célula em dobro explicava quase tantos vãos quanto a certa; só a coluna da direita (caixas 1x2) tem um vão de 1
  const frame = (rows = 10) => {
    const w = 760
    const h = 120 + rows * 64
    const data = new Uint8Array(w * h).fill(3)
    const fill = (x: number, y: number, fw: number, fh: number, v: number) => {
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) data[yy * w + xx] = v
    }
    const x0 = 100
    const y0 = 60
    fill(x0, y0, 9 * 64, rows * 64, 20) // fundo das caixas
    for (const c of [0, 2, 4, 6, 8, 9]) fill(x0 + c * 64, y0, 1, rows * 64 + 1, 60) // divisórias verticais
    for (let r = 0; r <= rows; r += 2) fill(x0, y0 + r * 64, 9 * 64 + 1, 1, 60) // horizontais, a cada 2 linhas
    return { w, h, data }
  }

  it('is read with the real cell, not twice it', () => {
    const g = detectGrid(frame())!
    expect(g.pitch).toBeCloseTo(64, 0)
    expect(g.cols).toBe(9)
    expect(g.rows).toBe(10)
  })

  it('is read with the real cell when a tooltip covers the right edge of the grid in the middle', () => {
    const f = frame(8) // a borda aparece em 3 células, some sob o tooltip e volta em mais 2
    for (let y = 60 + 3 * 64; y < 60 + 6 * 64; y++) for (let x = 100 + 8 * 64 + 20; x < 760; x++) f.data[y * f.w + x] = 3 // fundo do tooltip
    expect(detectGrid(f)!.pitch).toBeCloseTo(64, 0)
  })

  it('keeps twice the cell for a tooltip border at half a cell (a tooltip is at most 3 cells tall)', () => {
    // grid de verdade com célula de 128 e uma borda de tooltip vertical de 3 células de 64 no meio de uma célula
    const w = 760
    const h = 760
    const data = new Uint8Array(w * h).fill(3)
    const fill = (x: number, y: number, fw: number, fh: number, v: number) => {
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) data[yy * w + xx] = v
    }
    fill(100, 60, 4 * 128, 5 * 128, 20)
    for (let c = 0; c <= 4; c++) fill(100 + c * 128, 60, 1, 5 * 128 + 1, 60)
    for (let r = 0; r <= 5; r++) fill(100, 60 + r * 128, 4 * 128 + 1, 1, 60)
    fill(100 + 128 + 64, 60 + 128, 1, 3 * 64, 150) // borda do tooltip
    expect(detectGrid({ w, h, data })!.pitch).toBeCloseTo(128, 0)
  })
})
