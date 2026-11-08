import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Controller } from './controller'
import { Dataset } from './data/dataset'
import type { FramePrice, FrameResult, LabelReading } from './pipeline'
import type { BoxRect, GridGeometry } from './vision/types'

// a base publicada; perfil 5 = Northridge/TV Station/Aeroporto no modo Proibido. Uncommon Mystery Cargo 2x2 com o
// som 2 (Item_Container_Big_Metal_Up): Oil Drum, Propane Tank e High Energy Fuel; a 350.000 só o High Energy Fuel
const ds = new Dataset(JSON.parse(readFileSync('public/data/merchant.json', 'utf8')))
const GEOM: GridGeometry = { x0: 1254, y0: 190, pitch: 64, cols: 9, rows: 11 }
const UMC = 'Uncommon Mystery Cargo'
const BOXES: (BoxRect & { label: string })[] = [
  { col: 0, row: 0, w: 2, h: 2, clipped: false, label: UMC }, // A
  { col: 2, row: 0, w: 2, h: 2, clipped: false, label: UMC }, // B
  { col: 0, row: 10, w: 2, h: 1, clipped: true, label: UMC }, // cortada embaixo
]
const center = (b: BoxRect): [number, number] => [GEOM.x0 + (b.col + b.w / 2) * GEOM.pitch, GEOM.y0 + (b.row + b.h / 2) * GEOM.pitch]
const [A, B, CUT] = BOXES

function frame(t: number, opts: { cursor?: [number, number]; price?: FramePrice; boxes?: (BoxRect & { label: string })[] } = {}): FrameResult {
  const boxes = opts.boxes ?? BOXES
  const labels: LabelReading[] = boxes.filter((b) => !b.clipped).map(({ col, row, w, h, label }) => ({ col, row, w, h, label, hasText: true }))
  return {
    t,
    cursor: opts.cursor ? { t, x: opts.cursor[0], y: opts.cursor[1], score: 0.95 } : null,
    scan: { geometry: GEOM, boxes: boxes.map(({ label: _, ...b }) => b), uncertain: new Set(), overlays: [] },
    mean: 40,
    labels,
    tab: 'purchase',
    ...(opts.price && { price: opts.price }),
  }
}

/** Controlador com as caixas lidas e uma pegada com o som 2 na caixa dada. */
function picked(box: BoxRect = A): Controller {
  const c = new Controller(ds)
  c.setProfile(5)
  for (const t of [100, 500, 900]) c.onFrame(frame(t))
  for (const t of [1300, 1500, 1700]) c.onFrame(frame(t, { cursor: center(box) }))
  c.onPickup({ kind: 'pickup', t: 1900, soundId: 2, score: 0.9, hits: [{ soundId: 2, score: 0.9 }] })
  return c
}

const at = (b: BoxRect, gross: number, charged: number | null = null): FramePrice => ({ x: center(b)[0], y: center(b)[1], gross, charged })
const viewOf = (c: Controller, b: BoxRect) => c.view().boxes.find((x) => x.col === b.col && x.row === b.row)!
const names = (cs: { name: string }[] | null) => cs?.map((x) => x.name) ?? null

describe('price of a box', () => {
  it('keeps the ranking without price and adds a second one with the pools of that price', () => {
    const c = picked()
    const assigned = c.onFrame(frame(2300, { cursor: center(A), price: at(A, 350000, 280000) }))
    expect(assigned).toMatchObject({ box: { col: 0, row: 0, w: 2, h: 2, label: UMC }, gross: 350000, charged: 280000 })
    const v = viewOf(c, A)
    expect(names(v.candidates)).toEqual(['Oil Drum', 'High Energy Fuel', 'Propane Tank'])
    expect(v.price).toEqual({ gross: 350000, charged: 280000 })
    expect(names(v.pricedCandidates)).toEqual(['High Energy Fuel'])
    expect(v.pricedCandidates![0].pct).toBe(100)
  })

  it('treats a price with no pool (the discounted one) as no price', () => {
    const c = picked()
    c.onFrame(frame(2300, { cursor: center(A), price: at(A, 216000) }))
    expect(viewOf(c, A)).toMatchObject({ price: null, pricedCandidates: null })
  })

  it('writes nothing for the cut box or with the cursor off the boxes', () => {
    const c = picked()
    expect(c.onFrame(frame(2300, { price: at(CUT, 350000) }))).toBeNull()
    expect(c.onFrame(frame(2700, { price: { x: GEOM.x0 + 8 * GEOM.pitch + 10, y: GEOM.y0 + 5 * GEOM.pitch, gross: 350000, charged: null } }))).toBeNull()
    expect(c.view().boxes.every((b) => b.price === null)).toBe(true)
  })

  it('writes the price on the box under the cursor of the frame', () => {
    const c = picked(B)
    c.onFrame(frame(2300, { cursor: center(B), price: at(B, 350000) }))
    expect(viewOf(c, A).price).toBeNull()
    expect(viewOf(c, B).price).toEqual({ gross: 350000, charged: null })
  })

  it('follows the profile: no pool at that price in another map means no price, and back', () => {
    const c = picked()
    c.onFrame(frame(2300, { cursor: center(A), price: at(A, 350000) }))
    const noPool = [...ds.profiles.keys()].find((p) => !ds.hasPoolAt([p], ds.typeIds.get(UMC)!, 350000))!
    c.setProfile(noPool)
    expect(viewOf(c, A)).toMatchObject({ price: null, pricedCandidates: null })
    c.setProfile(5)
    expect(names(viewOf(c, A).pricedCandidates)).toEqual(['High Energy Fuel'])
  })

  it('does not empty the box when no item of its sound is in the pools of that price', () => {
    const c = picked()
    const umc = ds.typeIds.get(UMC)!
    const empty = [...ds.poolPrices].find(
      (p) => ds.hasPoolAt([5], umc, p) && !ds.poolsFor(5, umc, p).some((pool) => pool.entries.some((e) => ds.items.get(e.itemId)?.soundId === 2 && ds.items.get(e.itemId)?.size.join() === '2,2')),
    )!
    c.onFrame(frame(2300, { cursor: center(A), price: at(A, empty) }))
    expect(viewOf(c, A).pricedCandidates).toBeNull()
    expect(viewOf(c, A).candidates.length).toBe(3)
  })

  it('does not show items of another size when the pools of that price have the sound only in other sizes', () => {
    // rank() ignora o tamanho quando ele zera a lista: com o preço, isso traria itens que não cabem na caixa
    const c = picked()
    const umc = ds.typeIds.get(UMC)!
    const otherSize = [...ds.poolPrices].find((p) => {
      const items = ds.poolsFor(5, umc, p).flatMap((pool) => pool.entries.map((e) => ds.items.get(e.itemId)!)).filter((it) => it?.soundId === 2)
      return items.length > 0 && !items.some((it) => it.size.join() === '2,2')
    })
    expect(otherSize).toBeDefined()
    c.onFrame(frame(2300, { cursor: center(A), price: at(A, otherSize!) }))
    expect(viewOf(c, A).pricedCandidates).toBeNull()
  })

  it('shows the same view as before when no price was read', () => {
    const strip = (c: Controller) => c.view().boxes.map(({ uid: _, ...b }) => b)
    const withPrice = picked()
    withPrice.onFrame(frame(2300, { cursor: center(A), price: at(A, 350000) }))
    // a lista sem preço (a que o grid mostra com o switch desligado) não muda com a leitura
    expect(strip(withPrice).map((b) => b.candidates)).toEqual(strip(picked()).map((b) => b.candidates))
    const v = viewOf(picked(), A)
    expect(v).toMatchObject({ price: null, pricedCandidates: null })
  })
})
