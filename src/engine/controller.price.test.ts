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

/** O cursor parado sobre a caixa por 300 ms e o tooltip com o preço no último quadro (o preço só vale com o cursor
 * parado na caixa: o tooltip da caixa de antes acompanha o cursor por um instante). Devolve o que o quadro gravou. */
function read(c: Controller, b: BoxRect, price: FramePrice, t = 2300) {
  for (const dt of [300, 200, 100]) c.onFrame(frame(t - dt, { cursor: center(b) }))
  return last(c.onFrame(frame(t, { cursor: center(b), price })))
}

/** O último preço gravado no quadro, ou null. */
const last = <T>(xs: T[]): T | null => xs.at(-1) ?? null
const at = (b: BoxRect, gross: number, charged: number | null = null): FramePrice => ({ x: center(b)[0], y: center(b)[1], gross, charged })
const viewOf = (c: Controller, b: BoxRect) => c.view().boxes.find((x) => x.col === b.col && x.row === b.row)!
const names = (cs: { name: string }[] | null) => cs?.map((x) => x.name) ?? null

describe('price of a box', () => {
  it('keeps the ranking without price and adds a second one with the pools of that price', () => {
    const c = picked()
    const assigned = read(c, A, at(A, 350000, 280000))
    expect(assigned).toMatchObject({ box: { col: 0, row: 0, w: 2, h: 2, label: UMC }, gross: 350000, charged: 280000 })
    const v = viewOf(c, A)
    expect(names(v.candidates)).toEqual(['Oil Drum', 'High Energy Fuel', 'Propane Tank'])
    expect(v.price).toEqual({ gross: 350000, charged: 280000 })
    expect(names(v.pricedCandidates)).toEqual(['High Energy Fuel'])
    expect(v.pricedCandidates![0].pct).toBe(100)
  })

  it('treats a price with no pool (the discounted one) as no price', () => {
    const c = picked()
    read(c, A, at(A, 216000))
    expect(viewOf(c, A)).toMatchObject({ price: null, pricedCandidates: null })
  })

  it('writes nothing for the cut box or with the cursor off the boxes', () => {
    const c = picked()
    expect(read(c, CUT, at(CUT, 350000))).toBeNull()
    expect(read(c, A, { x: GEOM.x0 + 8 * GEOM.pitch + 10, y: GEOM.y0 + 5 * GEOM.pitch, gross: 350000, charged: null }, 3000)).toBeNull()
    expect(c.view().boxes.every((b) => b.price === null)).toBe(true)
  })

  it('writes the price on the box under the cursor of the frame', () => {
    const c = picked(B)
    read(c, B, at(B, 350000))
    expect(viewOf(c, A).price).toBeNull()
    expect(viewOf(c, B).price).toEqual({ gross: 350000, charged: null })
  })

  it('follows the profile: no pool at that price in another map means no price, and back', () => {
    const c = picked()
    read(c, A, at(A, 350000))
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
    read(c, A, at(A, empty))
    expect(viewOf(c, A).pricedCandidates).toBeNull()
    expect(viewOf(c, A).candidates.length).toBe(3)
  })

  it('does not show items of another size when the pools of that price have the sound only in other sizes', () => {
    // sem o som e o tamanho nas pools do mapa, rank() procura em todos os mapas: com o preço, isso traria itens de outro
    // mapa enquanto a lista sem preço tem itens deste
    const c = picked()
    const umc = ds.typeIds.get(UMC)!
    const otherSize = [...ds.poolPrices].find((p) => {
      const items = ds.poolsFor(5, umc, p).flatMap((pool) => pool.entries.map((e) => ds.items.get(e.itemId)!)).filter((it) => it?.soundId === 2)
      return items.length > 0 && !items.some((it) => it.size.join() === '2,2')
    })
    expect(otherSize).toBeDefined()
    read(c, A, at(A, otherSize!))
    expect(viewOf(c, A).pricedCandidates).toBeNull()
  })

  it('writes a price only with the cursor resting on the box (the tooltip of the box before lingers a moment)', () => {
    const c = picked()
    for (const t of [2000, 2100, 2200]) c.onFrame(frame(t, { cursor: center(A) }))
    // o cursor acabou de chegar na B e o tooltip ainda é o da A: nada
    expect(last(c.onFrame(frame(2250, { cursor: center(B), price: at(B, 70000) })))).toBeNull()
    // parado na B: grava na B
    expect(read(c, B, at(B, 350000), 2700)).toMatchObject({ box: { col: 2 }, gross: 350000 })
    expect(viewOf(c, A).price).toBeNull()
    // um quadro sem a seta no meio também não vale
    c.onFrame(frame(3000, { cursor: center(A) }))
    c.onFrame(frame(3100))
    c.onFrame(frame(3200, { cursor: center(A) }))
    expect(last(c.onFrame(frame(3250, { cursor: center(A), price: at(A, 350000) })))).toBeNull()
  })

  it('writes a price read in a frame between the scans at the next scan (the tooltip is looked for in every frame)', () => {
    const c = picked()
    for (const dt of [300, 200, 100]) c.onFrame(frame(2300 - dt, { cursor: center(B) }))
    const between: FrameResult = { t: 2300, cursor: { t: 2300, x: center(B)[0], y: center(B)[1], score: 0.95 }, scan: undefined, mean: 40, labels: [], price: at(B, 350000) }
    expect(last(c.onFrame(between))).toBeNull() // espera a próxima varredura dizer que o arranjo é o mesmo
    expect(last(c.onFrame(frame(2400, { cursor: center(B) })))).toMatchObject({ box: { col: B.col, row: B.row }, gross: 350000 })
    expect(viewOf(c, B).price).toEqual({ gross: 350000, charged: null })
  })

  it('reports once the same price read in several frames between the scans (one event per box and price)', () => {
    const c = picked()
    for (const dt of [300, 200, 100]) c.onFrame(frame(2300 - dt, { cursor: center(B) }))
    for (const t of [2300, 2333, 2366]) {
      c.onFrame({ t, cursor: { t, x: center(B)[0], y: center(B)[1], score: 0.95 }, scan: undefined, mean: 40, labels: [], price: at(B, 350000) })
    }
    const out = c.onFrame(frame(2400, { cursor: center(B), price: at(B, 350000) }))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ box: { col: B.col, row: B.row }, gross: 350000 })
  })

  it('drops a price read between the scans when the next scan sees the stock moved (scroll or purchase in between)', () => {
    const c = picked()
    for (const dt of [300, 200, 100]) c.onFrame(frame(2300 - dt, { cursor: center(B) }))
    const between: FrameResult = { t: 2300, cursor: { t: 2300, x: center(B)[0], y: center(B)[1], score: 0.95 }, scan: undefined, mean: 40, labels: [], price: at(B, 350000) }
    c.onFrame(between)
    // a lista rolou uma linha: a mesma caixa B agora aparece uma linha acima
    const scrolled = BOXES.map((b) => ({ ...b, row: b.row - 1 }))
    expect(last(c.onFrame(frame(2400, { cursor: center(B), boxes: scrolled })))).toBeNull()
    expect(c.view().boxes.every((b) => b.price === null)).toBe(true)
  })

  it('writes nothing from a frame between the scans when the last scan was not the vendor', () => {
    const c = picked()
    for (const dt of [300, 200, 100]) c.onFrame(frame(2300 - dt, { cursor: center(B) }))
    c.onFrame({ ...frame(2350, { cursor: center(B) }), tab: 'sell' })
    const between: FrameResult = { t: 2400, cursor: { t: 2400, x: center(B)[0], y: center(B)[1], score: 0.95 }, scan: undefined, mean: 40, labels: [], price: at(B, 350000) }
    expect(last(c.onFrame(between))).toBeNull()
  })

  it('with the tooltip title equal to the category of the box, the price needs only the frame before on the box', () => {
    const EMPTY: [number, number] = [GEOM.x0 + 6.5 * GEOM.pitch, GEOM.y0 + 0.5 * GEOM.pitch] // célula vazia
    const c = picked()
    c.onFrame(frame(2100, { cursor: EMPTY })) // 200 ms antes ainda fora das caixas
    c.onFrame(frame(2200, { cursor: center(B) }))
    expect(last(c.onFrame(frame(2300, { cursor: center(B), price: { ...at(B, 350000), title: UMC } })))).toMatchObject({ gross: 350000 })
    const d = picked()
    d.onFrame(frame(2100, { cursor: EMPTY }))
    d.onFrame(frame(2200, { cursor: center(B) }))
    expect(last(d.onFrame(frame(2300, { cursor: center(B), price: at(B, 350000) })))).toBeNull() // sem o nome: os 250 ms
  })

  it('coming from a box of the same category, the title cannot tell them apart: the full rest is needed', () => {
    const c = picked()
    c.onFrame(frame(2100, { cursor: center(A) })) // A e B são Uncommon Mystery Cargo
    c.onFrame(frame(2200, { cursor: center(B) }))
    expect(last(c.onFrame(frame(2300, { cursor: center(B), price: { ...at(B, 350000), title: UMC } })))).toBeNull()
    // 250 ms depois de sair de A (a amostra das 2100 saiu da janela)
    expect(last(c.onFrame(frame(2400, { cursor: center(B), price: { ...at(B, 350000), title: UMC } })))).toMatchObject({ gross: 350000 })
  })

  it('a tooltip title of another category is the tooltip of another box: no price, however long the cursor rests', () => {
    const c = picked()
    expect(read(c, B, { ...at(B, 350000), title: 'Mystery Cargo' })).toBeNull()
    expect(viewOf(c, B).price).toBeNull()
  })

  it('an unread title falls back to the cursor resting on the box', () => {
    const c = picked()
    expect(read(c, B, { ...at(B, 350000), title: null })).toMatchObject({ gross: 350000 })
  })

  it('writes nothing while the screen shows a reorganized stock the session has not accepted yet', () => {
    const c = picked()
    // A e B trocam de lugar com outros tamanhos: duas caixas sobre caixas guardadas diferentes (o vendedor reempacotou)
    const moved: (BoxRect & { label: string })[] = [
      { col: 0, row: 0, w: 1, h: 2, clipped: false, label: UMC },
      { col: 1, row: 0, w: 2, h: 1, clipped: false, label: UMC },
      { col: 3, row: 0, w: 1, h: 2, clipped: false, label: UMC },
    ]
    for (const dt of [300, 200]) c.onFrame(frame(2300 - dt, { cursor: center(B) }))
    c.onFrame(frame(2200, { cursor: center(B), boxes: moved })) // a 1ª varredura do arranjo novo: aguarda a próxima
    // o preço num quadro entre as varreduras (nas varreduras com o arranjo novo pendente o quadro já é descartado)
    const between: FrameResult = { t: 2300, cursor: { t: 2300, x: center(B)[0], y: center(B)[1], score: 0.95 }, scan: undefined, mean: 40, labels: [], price: { ...at(B, 350000), title: UMC } }
    expect(last(c.onFrame(between))).toBeNull()
    expect(last(c.onFrame(frame(2400, { cursor: center(B), boxes: moved })))).toBeNull() // a reorganização se confirma: descartado
    expect(c.view().boxes.every((b) => b.price === null)).toBe(true)
  })

  it('writes nothing with the arrow tip on the border between two boxes (the game may see the other one)', () => {
    // gravação 2026-11-07-192442, 22:25:22: a ponta da seta 1 px dentro da caixa de baixo, o tooltip da de cima
    const c = picked()
    const p: [number, number] = [GEOM.x0 + 2 * GEOM.pitch + 2, GEOM.y0 + GEOM.pitch] // 2 px dentro da B, junto da A
    for (const dt of [300, 200, 100]) c.onFrame(frame(3000 - dt, { cursor: p }))
    expect(last(c.onFrame(frame(3000, { cursor: p, price: { x: p[0], y: p[1], gross: 350000, charged: null } })))).toBeNull()
  })

  it('writes nothing right after a scroll under a still cursor (the tooltip of the box before may linger)', () => {
    // uma coluna de caixas de tamanhos variados (a rolagem não fica ambígua): rolar 2 linhas põe outra caixa sob o
    // cursor parado
    const SPEC: [number, number, number, number][] = [[0, 0, 2, 2], [0, 2, 2, 1], [0, 3, 1, 2], [1, 3, 1, 2], [0, 5, 2, 2], [0, 7, 2, 1], [0, 8, 2, 2]]
    const column = (shift: number) =>
      SPEC.map(([col, row, w, h], i) => ({ col, row: row - shift, w, h, clipped: false, label: i % 2 ? UMC : 'Mystery Cargo' })).filter((b) => b.row >= 0)
    const c = new Controller(ds)
    c.setProfile(5)
    const still: [number, number] = [GEOM.x0 + 0.5 * GEOM.pitch, GEOM.y0 + 3.5 * GEOM.pitch] // tela: coluna 0, linha 3
    for (const t of [100, 450, 800]) c.onFrame(frame(t, { boxes: column(0), cursor: still }))
    for (const t of [900, 1000, 1100]) c.onFrame(frame(t, { boxes: column(0), cursor: still }))
    // rolou 2 linhas entre as varreduras; o tooltip ainda pode ser o da caixa de antes
    const p = { x: still[0], y: still[1], gross: 70000, charged: null }
    expect(last(c.onFrame(frame(1150, { boxes: column(2), cursor: still, price: p })))).toBeNull()
    expect(c.session.rowOffset).toBe(2)
    // parado depois da rolagem: grava na caixa que está sob o cursor agora
    for (const t of [1250, 1350]) c.onFrame(frame(t, { boxes: column(2), cursor: still }))
    expect(last(c.onFrame(frame(1500, { boxes: column(2), cursor: still, price: p })))?.box.row).toBe(5)
  })

  it('keeps a good price when a later read is not a pool price at all (a misread "8000")', () => {
    const c = picked()
    read(c, A, at(A, 350000))
    expect(read(c, A, at(A, 8000), 3000)).toBeNull()
    expect(viewOf(c, A).price).toEqual({ gross: 350000, charged: null })
  })

  it('reading a price leaves the ranking without price untouched (the switch-off grid)', () => {
    const c = picked()
    const box = c.session.boxAtScreen(...center(A))!
    const before = box.ranking
    read(c, A, at(A, 350000))
    expect(box.ranking).toBe(before)
  })

  it('shows the same view as before when no price was read', () => {
    const strip = (c: Controller) => c.view().boxes.map(({ uid: _, ...b }) => b)
    const withPrice = picked()
    read(withPrice, A, at(A, 350000))
    // a lista sem preço (a que o grid mostra com o switch desligado) não muda com a leitura
    expect(strip(withPrice).map((b) => b.candidates)).toEqual(strip(picked()).map((b) => b.candidates))
    const v = viewOf(picked(), A)
    expect(v).toMatchObject({ price: null, pricedCandidates: null })
  })
})

describe('category from the tooltip title', () => {
  // gravação 2026-12-20-214632, 00:46:54: o tooltip cobre parte da caixa sob o cursor, que sai incerta e sem leitura do
  // rótulo; o nome no alto do tooltip é a categoria dela
  const unread = BOXES.map((b) => ({ ...b, label: null as unknown as string }))
  const frameNoLabels = (t: number, opts: { cursor?: [number, number]; price?: FramePrice } = {}): FrameResult => ({ ...frame(t, { ...opts, boxes: unread }), labels: [] })

  it('a box without category takes the title read twice with the cursor resting on it', () => {
    const c = new Controller(ds)
    c.setProfile(5)
    for (const t of [100, 500, 900]) c.onFrame(frameNoLabels(t))
    for (const t of [1300, 1400, 1500, 1600]) c.onFrame(frameNoLabels(t, { cursor: center(B) }))
    expect(viewOf(c, B).label).toBeNull()
    c.onFrame(frameNoLabels(1700, { cursor: center(B), price: { ...at(B, 350000), title: UMC } }))
    c.onFrame(frameNoLabels(1800, { cursor: center(B), price: { ...at(B, 350000), title: UMC } }))
    expect(viewOf(c, B).label).toBe(UMC)
    expect(viewOf(c, A).label).toBeNull()
  })

  it('not while the cursor just arrived from another box (the tooltip may still be the other one)', () => {
    const c = new Controller(ds)
    c.setProfile(5)
    for (const t of [100, 500, 900]) c.onFrame(frameNoLabels(t))
    for (const t of [1300, 1400, 1500, 1600]) c.onFrame(frameNoLabels(t, { cursor: center(A) }))
    c.onFrame(frameNoLabels(1700, { cursor: center(B), price: { ...at(B, 350000), title: 'Mystery Cargo' } }))
    c.onFrame(frameNoLabels(1800, { cursor: center(B), price: { ...at(B, 350000), title: 'Mystery Cargo' } }))
    expect(viewOf(c, B).label).toBeNull()
  })
})
