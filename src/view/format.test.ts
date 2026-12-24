import { describe, expect, it } from 'vitest'
import { boxDisplay, pctLabel, priceTag, RARITY_COLORS, shownList } from './format'
import type { BoxView } from '../engine/view'

const box = (over: Partial<BoxView>): BoxView => ({ uid: 1, col: 0, row: 0, w: 2, h: 1, clipped: false, label: null, picks: 0, candidates: [], otherMaps: false, revealed: false, price: null, pricedCandidates: null, pricedOtherMaps: false, ...over })
const cand = (name: string, pct: number, rarity = 5) => ({ itemId: 1, name, pct, rarity, icon: `data/icons/${name}.png` })

describe('boxDisplay', () => {
  it('shows the category of a box not yet picked, with no rarity color', () => {
    // o tamanho já está no desenho do grid; a categoria diz mais
    expect(boxDisplay(box({ label: 'Mystery Cargo' }))).toEqual({ text: 'Mystery Cargo', pct: null, count: 0, color: null, edge: null, icon: null, hint: true, priceTag: null })
  })
  it('leaves a box not yet picked and without a category blank', () => {
    expect(boxDisplay(box({}))).toEqual({ text: '', pct: null, count: 0, color: null, edge: null, icon: null, hint: true, priceTag: null })
  })
  it('paints the rarity of the most likely item', () => {
    const d = boxDisplay(box({ picks: 1, candidates: [cand('A', 60, 6), cand('B', 40, 3)] }))
    expect(d.color).toBe(RARITY_COLORS[6])
    expect(d.count).toBe(2)
    expect(d.icon).toBeNull()
  })
  it('shows the icon only when a single item is left', () => {
    expect(boxDisplay(box({ picks: 1, candidates: [cand('PSU', 100, 4)] })).icon).toBe('data/icons/PSU.png')
  })
  it('shows name and percentage, not the icon, while another item is possible, however unlikely', () => {
    // um item raro com o mesmo som e tamanho não pode sumir atrás da imagem do comum
    expect(boxDisplay(box({ picks: 1, candidates: [cand('Car Battery', 99.95, 5), cand('Tablet', 0.05, 6)] }))).toEqual({
      text: 'Car Battery', pct: 99, count: 2, color: RARITY_COLORS[5], edge: { high: RARITY_COLORS[6], low: RARITY_COLORS[5] }, icon: null, hint: false, priceTag: null,
    })
  })
  it('never shows 100% while another item is possible', () => {
    expect(boxDisplay(box({ picks: 1, candidates: [cand('A', 99.95), cand('B', 0.05)] })).pct).toBe(99)
    expect(boxDisplay(box({ picks: 1, candidates: [cand('A', 100)] })).pct).toBe(100)
  })
  it('splits the border between the highest and the lowest rarity among the candidates', () => {
    const d = boxDisplay(box({ picks: 1, candidates: [cand('Gungnir', 49, 5), cand('Metal Heart', 49, 5), cand('EEG', 0.6, 6), cand('Toolkit', 0.4, 4)] }))
    expect(d.edge).toEqual({ high: RARITY_COLORS[6], low: RARITY_COLORS[4] })
  })
  it('keeps a plain border when all candidates share one rarity', () => {
    expect(boxDisplay(box({ picks: 1, candidates: [cand('UPS', 50, 5), cand('Vector', 50, 5)] })).edge).toBeNull()
    expect(boxDisplay(box({ picks: 1, candidates: [cand('PSU', 100, 4)] })).edge).toBeNull()
  })
  it('shows the revealed item with its picture before any pickup', () => {
    // o jogo revelou a caixa (imagem do item dentro dela): o item aparece já, sem precisar pegar
    expect(boxDisplay(box({ label: 'Tools', revealed: true, candidates: [cand('Portable Jack', 100, 4)] }))).toMatchObject({
      text: 'Portable Jack', pct: 100, icon: 'data/icons/Portable Jack.png', color: RARITY_COLORS[4], hint: false,
    })
  })
  it('shows ? when a picked box has no candidates', () => {
    expect(boxDisplay(box({ picks: 1 }))).toEqual({ text: '?', pct: null, count: 0, color: null, edge: null, icon: null, hint: false, priceTag: null })
  })
  it('has no green rarity color for the rarities in the base', () => {
    expect(Object.keys(RARITY_COLORS).map(Number)).toEqual([1, 3, 4, 5, 6])
  })
})

describe('boxDisplay with the price switch', () => {
  const oil = { itemId: 1, name: 'Oil Drum', pct: 59, rarity: 4, icon: 'data/icons/1.png' }
  const fuel = { itemId: 2, name: 'High Energy Fuel', pct: 21, rarity: 5, icon: 'data/icons/2.png' }
  const tank = { itemId: 3, name: 'Propane Tank', pct: 20, rarity: 4, icon: 'data/icons/3.png' }
  const priced = box({ w: 2, h: 2, picks: 1, candidates: [oil, fuel, tank], price: { gross: 350000, charged: null }, pricedCandidates: [{ ...fuel, pct: 100 }] })

  it('is the same as today with the switch off, with no price tag', () => {
    const off = boxDisplay(priced, false)
    expect(off).toEqual({ ...boxDisplay(box({ w: 2, h: 2, picks: 1, candidates: [oil, fuel, tank] })), priceTag: null })
    expect(off.text).toBe('Oil Drum')
  })

  it('uses the items of the pools of that price with the switch on, and shows the price tag', () => {
    expect(boxDisplay(priced, true)).toMatchObject({ text: 'High Energy Fuel', pct: 100, count: 1, icon: 'data/icons/2.png', color: RARITY_COLORS[5], edge: null, priceTag: '350k' })
  })

  it('is the same as off for a box with no price, even with the switch on', () => {
    const plain = box({ w: 2, h: 2, picks: 1, candidates: [oil, fuel, tank] })
    expect(boxDisplay(plain, true)).toEqual(boxDisplay(plain, false))
  })

  it('shows the price tag on a box not yet picked, which keeps showing its category', () => {
    expect(boxDisplay(box({ label: 'Mystery Cargo', price: { gross: 70000, charged: 56000 } }), true)).toMatchObject({ text: 'Mystery Cargo', hint: true, priceTag: '70k' })
  })

  it('writes the gross price in thousands', () => {
    expect([6000, 27000, 270000, 550000].map(priceTag)).toEqual(['6k', '27k', '270k', '550k'])
  })
})

describe('shownList (the grid and the box panel show the same list)', () => {
  const oil = { itemId: 1, name: 'Oil Drum', pct: 59, rarity: 4, icon: null }
  const fuel = { itemId: 2, name: 'High Energy Fuel', pct: 100, rarity: 5, icon: null }
  const b = box({ w: 2, h: 2, picks: 1, candidates: [oil], otherMaps: true, price: { gross: 350000, charged: null }, pricedCandidates: [fuel], pricedOtherMaps: false })

  it('is the list of the price, with its own size note, when the switch is on and the box has a price', () => {
    expect(shownList(b, true)).toEqual({ candidates: [fuel], otherMaps: false })
  })

  it('is the list without price when the switch is off or the box has none', () => {
    expect(shownList(b, false)).toEqual({ candidates: [oil], otherMaps: true })
    expect(shownList({ ...b, price: null, pricedCandidates: null, pricedOtherMaps: false }, true)).toEqual({ candidates: [oil], otherMaps: true })
  })
})

describe('pctLabel (the panel writes percentages like the grid)', () => {
  it('says 100% only with a single item', () => {
    expect(pctLabel(100, 1)).toBe('100%')
    expect(pctLabel(99.95, 2)).toBe('99%')
  })
  it('rounds to the nearest percent', () => {
    expect(pctLabel(59.5, 3)).toBe('60%')
  })
  it('writes <1% below 1', () => {
    expect(pctLabel(0.05, 2)).toBe('<1%')
  })
})
