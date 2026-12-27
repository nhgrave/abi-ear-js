import { expect, it } from 'vitest'
import { estimateRowShift } from './scroll'
import type { BoxRect } from './types'
import { hasFixtures } from '../../test-utils/fixtures'
import { goldenScan } from '../golden-scan'

const b = (col: number, row: number, w: number, h: number, clipped = false): BoxRect => ({ col, row, w, h, clipped })
const LAYOUT = [b(0, 0, 2, 2), b(2, 0, 1, 2), b(3, 1, 3, 2), b(0, 3, 1, 1), b(6, 2, 2, 3)]
const shifted = (boxes: BoxRect[], k: number) => boxes.map((x) => ({ ...x, row: x.row + k }))

it('no scroll is zero', () => {
  expect(estimateRowShift(LAYOUT, LAYOUT)).toBe(0)
})

it('detects shift in both directions', () => {
  expect(estimateRowShift(LAYOUT, shifted(LAYOUT, 3))).toBe(3)
  expect(estimateRowShift(LAYOUT, shifted(LAYOUT, -2))).toBe(-2)
})

it('partial overlap is still found', () => {
  const curr = [...shifted(LAYOUT, -2).slice(2), b(1, 5, 2, 1)] // duas caixas saíram, uma entrou
  expect(estimateRowShift(LAYOUT, curr)).toBe(-2)
})

it('clipped boxes are ignored and an unrelated layout is null', () => {
  expect(estimateRowShift([b(0, 0, 1, 1, true)], LAYOUT)).toBeNull()
  expect(estimateRowShift(LAYOUT, [b(8, 8, 1, 1), b(7, 9, 1, 1)])).toBeNull()
  expect(estimateRowShift([], LAYOUT)).toBeNull()
})

it.skipIf(!hasFixtures('frames', 'frame_12_5.json'))('real frames scrolled five rows', () => {
  expect(estimateRowShift(goldenScan('frame_12_5').boxes, goldenScan('frame_22_5').boxes)).toBe(5)
})

it('two shifts explaining the same number of boxes is ambiguous', () => {
  // gravação 155614, 18:56:40: duas leituras parciais (arrasto); 1 e 3 linhas explicam 5 caixas cada
  const parse = (s: string) => s.split(' ').map((t) => { const [c, r, wh] = t.split(','); const [w, h] = wh.split('x').map(Number); return b(Number(c), Number(r), w, h) })
  const prev = parse('0,0,1x1 1,0,1x1 2,0,1x1 3,0,1x1 4,0,1x1 5,0,1x1 6,0,1x1 7,0,1x1 8,0,1x1 0,1,2x1 2,1,2x1 4,1,1x2 5,1,1x2 6,1,2x1 0,2,2x2 2,2,2x2 6,2,2x2 4,3,2x2 0,4,2x2 2,4,2x2 0,6,2x2 2,6,2x3')
  const curr = parse('4,0,2x2 0,1,2x2 2,1,2x2 6,1,2x2 4,2,2x2 0,3,2x2 2,3,2x3 6,3,3x2')
  expect(estimateRowShift(prev, curr)).toBeNull()
})

it('uses the categories read to tell apart rows of boxes with the same shapes', () => {
  // gravação 2026-11-29-190317, 22:03:24: colunas de 2x3 que se repetem a cada 3 linhas; rolar 3 linhas ou não rolar
  // explica as mesmas formas, e só a categoria de cada caixa diz qual foi
  const cats = ['Mystery Cargo', 'Uncommon Mystery Cargo', 'Rare Mystery Cargo']
  const grid = (rows: number[], cat: (col: number, row: number) => string) => {
    const boxes: BoxRect[] = []
    const labels = new Map<string, string>()
    for (const r of rows) for (const c of [0, 2, 4]) {
      boxes.push(b(c, r, 2, 3))
      labels.set(`${c},${r}`, cat(c, r))
    }
    return { boxes, labels }
  }
  const content = (c: number, r: number) => cats[(c / 2 + r / 3) % 3] // categoria pela posição no estoque
  const prev = grid([0, 3, 6], (c, r) => content(c, r))
  const curr = grid([0, 3, 6], (c, r) => content(c, r + 3)) // rolou 3 linhas: a linha 3 do estoque está no alto
  expect(estimateRowShift(prev.boxes, curr.boxes)).toBe(0) // só pelas formas: não rolou (errado)
  expect(estimateRowShift(prev.boxes, curr.boxes, undefined, prev.labels, curr.labels)).toBe(-3)
  // categoria não lida (null) não impede o casamento
  const unread = new Map([...curr.labels].map(([k, v]) => [k, k.startsWith('0,') ? null : v]))
  expect(estimateRowShift(prev.boxes, curr.boxes, undefined, prev.labels, unread)).toBe(-3)
})

it('counts the share of matches only among boxes that land on cells it can see', () => {
  // gravação 2026-11-29-211510, 00:15:13.8: rolou uma linha para cima e um tooltip cobre 27 células; só 2 caixas de
  // antes caem fora dele, e as duas casam. Contra as 9 caixas de antes ficava abaixo de 40%: incerto, e a sessão
  // punha a vista abaixo de tudo o que já tinha visto
  const parse = (s: string) => s.split(' ').map((t) => { const [c, r, wh] = t.split(','); const [w, h] = wh.split('x').map(Number); return b(Number(c), Number(r), w, h) })
  const prev = parse('0,1,2x2 2,1,2x2 4,1,2x2 6,1,2x2 0,3,2x3 2,3,2x3 4,3,2x3 6,3,3x2 0,6,3x2')
  const prevLabels = new Map([['0,1', 'Flammables'], ['2,1', 'Flammables'], ['4,1', 'Flammables'], ['6,1', 'Mystery Cargo'], ['0,3', 'Uncommon Mystery Cargo'],
    ['2,3', 'Uncommon Mystery Cargo'], ['4,3', 'Uncommon Mystery Cargo'], ['6,3', 'Energy Items'], ['0,6', 'Energy Items']])
  const curr = parse('0,0,2x2 2,0,2x2 4,0,2x2 6,0,2x2 6,2,2x2 6,4,3x2 0,5,1x1 0,6,2x1 6,6,3x2')
  const currLabels = new Map<string, string | null>([['0,0', 'Household Items'], ['2,0', 'Household Items'], ['4,0', 'Rare Mystery Cargo'], ['6,0', 'Building Materials'],
    ['6,2', 'Mystery Cargo'], ['6,4', 'Energy Items'], ['0,5', null], ['0,6', null], ['6,6', 'Mystery Cargo']])
  const uncertain = new Set('0,2 0,3 1,2 0,4 1,3 1,4 1,5 2,2 3,2 2,3 2,4 2,5 2,6 3,5 3,6 3,3 3,4 4,2 5,2 5,3 4,3 4,4 4,5 4,6 5,4 5,5 5,6'.split(' '))
  expect(estimateRowShift(prev, curr, undefined, prevLabels, currLabels)).toBeNull()
  expect(estimateRowShift(prev, curr, undefined, prevLabels, currLabels, { rows: 9, uncertain })).toBe(1)
})
