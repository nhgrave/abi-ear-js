/** Estoque reorganizado depois de uma compra (de qualquer jogador): a lista é reempacotada.
 * Sem preço na v0.1: as caixas são marcadas pelo `picks` (que `takeDataFrom` também copia). */
import { describe, expect, it } from 'vitest'
import { align } from './reflow'
import { REFLOW_HOLD_MS, TrackedBox, VendorSession } from './session'
import { goldenScan } from './golden-scan'
import { cellKey, type BoxRect, type GridScan } from './vision/types'
import { hasFixtures } from '../test-utils/fixtures'

const U = 'Uncommon Mystery Cargo'
const MC = 'Mystery Cargo'
const E = 'Energy Items'
const P = 'Paper'
const F = 'Flammables'
const H = 'Household Items'

type Box = { col: number; row: number; label: string | null; h: number }
const rowOf = (labels: string[], row = 0): Box[] => labels.map((label, col) => ({ col, row, label, h: 1 }))
const column = (labels: string[], rows: number[]): Box[] => labels.map((label, i) => ({ col: 0, row: rows[i], label, h: 1 }))

// ----- alinhamento de uma sequência de mesmo tamanho

describe('align', () => {
  it('unchanged sequence maps to itself', () => {
    expect(align(rowOf([U, MC, E]), rowOf([U, MC, E]), 0, 10, false)).toEqual([0, 1, 2])
  })

  it('boxes after the bought one move back', () => {
    expect(align(rowOf([U, E, MC, P]), rowOf([U, MC, P]), 0, 10, false)).toEqual([0, 2, 3])
  })

  it('twin of the bought box has no known origin', () => {
    // duas Mystery Cargo seguidas, uma foi comprada: a que ficou pode ser qualquer uma das duas
    expect(align(rowOf([U, MC, MC, E, E]), rowOf([U, MC, E, E]), 0, 10, false)).toEqual([0, null, 3, 4])
  })

  it('box entering from below has no origin', () => {
    expect(align(column([MC, P], [0, 4]), column([P, E], [0, 9]), 0, 10, false)).toEqual([1, null])
  })

  it('scrolled view cannot tell identical boxes apart', () => {
    // vista rolada: a primeira pode ter saído por cima, as outras subido, e uma entrado por baixo
    const old = column([MC, MC, MC], [5, 9, 14])
    expect(align(old, column([MC, MC, MC], [5, 9, 14]), 5, 15, true)).toEqual([null, null, null])
  })

  it('scrolled view with distinct labels still aligns', () => {
    const old = column([MC, P, E], [5, 9, 12])
    expect(align(old, column([P, E, F], [5, 9, 14]), 5, 15, true)).toEqual([1, 2, null])
  })

  it('unchanged view in the middle of the stock is not ambiguous', () => {
    const old = column([MC, MC, MC], [5, 9, 11])
    expect(align(old, column([MC, MC, MC], [5, 9, 11]), 5, 15, true)).toEqual([0, 1, 2])
  })
})

// ----- quadros reais: "MeuHomii spent 40,000 Koen on a mystery cargo" (e o aviso desceu o painel 37 px)

const labelMap = (entries: [number, number, string][]) => new Map(entries.map(([c, r, l]) => [cellKey(c, r), l]))
const BEFORE = labelMap([
  [0, 0, U], [1, 0, MC], [2, 0, MC], [3, 0, E], [4, 0, E], [5, 0, MC], [7, 0, MC], [8, 0, MC],
  [0, 1, P], [1, 1, P], [2, 1, P], [3, 1, MC], [4, 1, MC], [5, 1, MC],
  [6, 2, F], [0, 3, H], [2, 3, F], [4, 3, F], [6, 4, F], [0, 5, F],
  [2, 5, U], [5, 6, U], [7, 6, MC], [0, 7, MC], [3, 7, MC],
])
const AFTER = labelMap([
  [0, 0, U], [1, 0, MC], [2, 0, E], [3, 0, E], [4, 0, MC], [6, 0, MC], [7, 0, MC], [8, 0, P],
  [0, 1, P], [1, 1, P], [2, 1, MC], [3, 1, MC], [4, 1, MC],
  [5, 2, F], [7, 2, H], [0, 3, F], [2, 3, F], [4, 4, F], [6, 4, F],
  [0, 5, U], [3, 6, U], [5, 6, MC], [7, 6, MC], [0, 7, MC],
])

function boughtAndRepacked(): VendorSession {
  const s = new VendorSession()
  s.applyScan(goldenScan('reflow_before'), BEFORE, 0)
  for (const [key, box] of s.boxes) {
    const [c, r] = key.split(',').map(Number)
    box.picks = 1000 * (c + 10 * r) + 7 // marca cada caixa pela posição de antes
  }
  const after = goldenScan('reflow_after')
  for (let i = 1; i < 5; i++) s.applyScan(after, AFTER, 500 * i)
  return s
}

/** "col,row" de antes da compra. */
const origin = (box: TrackedBox) => (box.picks === 0 ? null : `${(Math.floor((box.picks - 7) / 1000)) % 10},${Math.floor((box.picks - 7) / 10000)}`)

describe.skipIf(!hasFixtures('frames', 'reflow_before.json'))('real frames', () => {
  it('results follow the boxes after a purchase', () => {
    const s = boughtAndRepacked()
    const found = new Map([...s.boxes].map(([k, b]) => [k, [b.w, b.h, b.label, origin(b)]]))
    const expected: Record<string, [number, number, string, string]> = {
      '0,0': [1, 1, U, '0,0'], // antes da caixa comprada: não mudou
      '2,0': [1, 1, E, '3,0'],
      '3,0': [1, 1, E, '4,0'],
      '4,0': [2, 1, MC, '5,0'],
      '8,0': [1, 2, P, '0,1'],
      '0,1': [1, 2, P, '1,1'],
      '4,1': [1, 2, MC, '5,1'],
      '5,2': [2, 2, F, '6,2'],
      '7,2': [2, 2, H, '0,3'],
      '0,5': [3, 2, U, '2,5'],
      '3,6': [2, 3, U, '5,6'],
      '0,7': [3, 2, MC, '0,7'],
    }
    for (const [key, value] of Object.entries(expected)) expect(found.get(key), key).toEqual(value)
  })

  it('twin of the bought box loses its result', () => {
    // (1, 0) e (2, 0) eram duas Mystery Cargo 1x1; uma foi comprada e não há como saber qual
    const s = boughtAndRepacked()
    expect(s.boxes.get('1,0')!.label).toBe(MC)
    expect(s.boxes.get('1,0')!.picks).toBe(0)
  })

  it('box seen with a tooltip waits for a clean scan', () => {
    const s = new VendorSession()
    s.applyScan(goldenScan('reflow_before'), BEFORE, 0)
    s.boxes.get('3,0')!.picks = 123
    for (let i = 1; i < 5; i++) s.applyScan(goldenScan('live_tooltip_right'), AFTER, 500 * i) // mesmo estoque, com tooltip
    expect(s.boxes.get('3,0')!.picks).toBe(123)
    expect(s.boxes.get('3,0')!.label).toBe(E) // nada refeito ainda
  })
})

// ----- caixas fora da vista

const GEOM = { x0: 0, y0: 0, pitch: 64, cols: 6, rows: 4 }
const grid = (...boxes: [number, number, number, number][]): GridScan => ({
  geometry: GEOM,
  boxes: boxes.map(([col, row, w, h]): BoxRect => ({ col, row, w, h, clipped: false })),
  uncertain: new Set(),
  overlays: [],
})

describe('boxes out of view', () => {
  it('box out of view is kept but marked when the stock moves', () => {
    const s = new VendorSession()
    s.applyScan(grid([0, 0, 1, 1], [1, 0, 2, 1], [3, 0, 1, 1]), new Map(), 0)
    const far = new TrackedBox(0, 20, 2, 2, false, { label: F, picks: 5 })
    s.boxes.set(far.key, far) // vista antes, rolando lá embaixo
    const repacked = grid([0, 0, 2, 1], [2, 0, 1, 1], [3, 0, 2, 1])
    s.applyScan(repacked, new Map(), 500)
    s.applyScan(repacked, new Map(), 1000)
    expect(s.boxes.get('0,20')!.stale).toBe(true)
    expect(s.boxes.get('0,20')!.picks).toBe(5)
    expect([...s.boxes].filter(([k, b]) => k !== '0,20' && b.stale)).toEqual([])
  })

  it('marked box seen again in the same place is confirmed', () => {
    const s = new VendorSession()
    s.applyScan(grid([0, 0, 2, 2], [2, 0, 1, 1]), new Map(), 0)
    s.boxes.get('0,0')!.stale = true
    s.boxes.get('0,0')!.picks = 5
    s.applyScan(grid([0, 0, 2, 2], [2, 0, 1, 1]), labelMap([[0, 0, F]]), 500)
    expect(s.boxes.get('0,0')!.stale).toBe(false)
    expect(s.boxes.get('0,0')!.picks).toBe(5)
  })

  it('marked box with another label in its place is dropped', () => {
    const s = new VendorSession()
    s.applyScan(grid([0, 0, 2, 2], [2, 0, 1, 1]), labelMap([[0, 0, F]]), 0)
    s.boxes.get('0,0')!.stale = true
    s.boxes.get('0,0')!.picks = 5
    s.applyScan(grid([0, 0, 2, 2], [2, 0, 1, 1]), labelMap([[0, 0, H]]), 500)
    expect(s.boxes.get('0,0')!.label).toBe(H)
    expect(s.boxes.get('0,0')!.picks).toBe(0)
  })
})

// ----- gravação 2026-11-14-015044, 04:52:42: o jogador comprou a Uncommon Military Items 2x2 em (4, 3). As 2x2 de
// depois andaram para trás sem mudar o desenho do grid nas mesmas posições (só o rótulo mudou), a 3x2 subiu para
// (6, 5) e a 2x3, coberta pelo tooltip na 1ª leitura, foi para (0, 6). Os rótulos chegam como na página: pelas
// leituras do quadro (hints), não pela sessão

describe('purchase that keeps most of the grid drawing (recording 2026-11-14-015044)', () => {
  const G9 = { x0: 0, y0: 0, pitch: 64, cols: 9, rows: 10 }
  type L = [col: number, row: number, w: number, h: number, label: string]
  const UMI = 'Uncommon Military Items'
  const CO = 'Collectibles'
  const CP = 'Computer Parts'
  const MI = 'Military Items'
  const top: L[] = [
    [0, 0, 1, 1, U], [1, 0, 1, 1, U], [2, 0, 1, 1, MC], [3, 0, 1, 1, E], [8, 0, 1, 2, 'Uncommon Collectibles'],
    [0, 1, 2, 1, U], [2, 1, 2, 1, CO], [4, 1, 1, 2, MC], [5, 1, 1, 2, MC], [6, 1, 2, 1, U],
    [0, 2, 2, 1, CP], [2, 2, 2, 1, CP], [6, 2, 2, 1, CP], [0, 3, 2, 1, U], [2, 3, 2, 1, MI],
  ]
  const before: L[] = [...top, [4, 3, 2, 2, UMI], [6, 3, 2, 2, U], [0, 4, 2, 2, MC], [2, 4, 2, 2, MC], [4, 5, 2, 2, MC], [6, 5, 2, 2, MC], [0, 6, 3, 2, U], [3, 7, 2, 3, MC]]
  const after: L[] = [...top, [4, 3, 2, 2, U], [6, 3, 2, 2, MC], [0, 4, 2, 2, MC], [2, 4, 2, 2, MC], [4, 5, 2, 2, MC], [6, 5, 3, 2, U], [0, 6, 2, 3, MC]]
  const scanOf = (ls: L[], hidden: (l: L) => boolean = () => false): GridScan => ({
    geometry: G9,
    boxes: ls.filter((l) => !hidden(l)).map(([col, row, w, h]): BoxRect => ({ col, row, w, h, clipped: false })),
    uncertain: new Set(ls.filter(hidden).flatMap(([c, r, w, h]) => Array.from({ length: w * h }, (_, i) => cellKey(c + (i % w), r + Math.floor(i / w))))),
    overlays: [],
  })
  const hintsOf = (ls: L[], hidden: (l: L) => boolean = () => false) => labelMap(ls.filter((l) => !hidden(l)).map(([c, r, , , l]) => [c, r, l]))
  // as leituras reais depois da compra: na 1ª o tooltip cobre a parte de baixo (a 2x3 e as linhas 7 a 9), na 2ª as
  // duas 2x2 de cima à direita; só depois vêm leituras limpas
  const firstCover = (l: L) => l[1] >= 6 && l[0] < 6
  const secondCover = (l: L) => l[1] === 3 && l[0] >= 4

  it('the boxes keep their picks when they move back', () => {
    const s = new VendorSession()
    s.applyScan(scanOf(before), new Map(), 0, hintsOf(before))
    for (const [key, box] of s.boxes) {
      box.label = before.find(([c, r]) => cellKey(c, r) === key)![4]
      box.picks = 100 + Number(key.replace(',', '')) // marca cada caixa pela posição de antes
    }
    s.applyScan(scanOf(after, firstCover), new Map(), 400, hintsOf(after, firstCover))
    s.applyScan(scanOf(after, secondCover), new Map(), 600, hintsOf(after, secondCover))
    for (const t of [800, 1200, 1600]) s.applyScan(scanOf(after), new Map(), t, hintsOf(after))
    const picksAt = (c: number, r: number) => s.boxes.get(cellKey(c, r))?.picks
    expect(picksAt(4, 3)).toBe(100 + 63) // a Uncommon Mystery Cargo que estava em (6, 3)
    expect(picksAt(6, 3)).toBe(100 + 4) // a 1ª Mystery Cargo 2x2, de (0, 4)
    expect(picksAt(0, 4)).toBe(100 + 24)
    expect(picksAt(2, 4)).toBe(100 + 45)
    expect(picksAt(4, 5)).toBe(100 + 65)
    expect(picksAt(6, 5)).toBe(100 + 6) // a 3x2 de (0, 6)
    expect(picksAt(0, 6)).toBe(100 + 37) // a 2x3 de (3, 7)
    expect(picksAt(2, 3)).toBe(100 + 23) // antes da caixa comprada: não mudou
  })
})

describe('a reorganization that does not come (labels misread in one scan)', () => {
  const G = { x0: 0, y0: 0, pitch: 64, cols: 6, rows: 4 }
  const scanWith = (uncertain: string[] = []): GridScan => ({
    geometry: G,
    boxes: [[0, 0, 2, 2], [2, 0, 2, 2], [4, 0, 2, 2]].map(([col, row, w, h]): BoxRect => ({ col, row, w, h, clipped: false })),
    uncertain: new Set(uncertain),
    overlays: [],
  })
  const right = labelMap([[0, 0, MC], [2, 0, U], [4, 0, F]])
  const misread = labelMap([[0, 0, U], [2, 0, MC], [4, 0, F]]) // dois rótulos trocados num quadro

  it('a later scan without boxes out of place is applied even with something covered (no freeze)', () => {
    const s = new VendorSession()
    s.applyScan(scanWith(), new Map(), 0, right)
    for (const [key, box] of s.boxes) box.label = right.get(key)!
    expect(s.applyScan(scanWith(), new Map(), 400, misread)).toBe(false) // parece reorganização: espera
    expect(s.settled).toBe(false)
    // depois, leituras certas com uma célula coberta (tooltip) longe dali
    expect(s.applyScan(scanWith(['5,3']), new Map(), 800, right)).toBe(true)
    expect(s.settled).toBe(true)
  })

  it('a pending reorganization holds covered scans for at most REFLOW_HOLD_MS', () => {
    const s = new VendorSession()
    s.applyScan(scanWith(), new Map(), 0, right)
    for (const [key, box] of s.boxes) box.label = right.get(key)!
    s.applyScan(scanWith(), new Map(), 400, misread)
    // uma caixa ainda lida fora do lugar, sempre com algo coberto: espera, mas não para sempre
    expect(s.applyScan(scanWith(['5,3']), new Map(), 800, labelMap([[0, 0, U], [2, 0, U], [4, 0, F]]))).toBe(false)
    expect(s.applyScan(scanWith(['5,3']), new Map(), 400 + REFLOW_HOLD_MS + 100, labelMap([[0, 0, U], [2, 0, U], [4, 0, F]]))).toBe(true)
    expect(s.settled).toBe(true)
  })
})
