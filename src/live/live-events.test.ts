import { describe, expect, it } from 'vitest'
import { boxSnapshot, LIST_ITEMS, LiveEvents, pickupEvent, priceEvent } from './live-events'
import { TrackedBox } from '../engine/session'
import type { Item } from '../engine/data/dataset'

const pickup = { kind: 'pickup' as const, t: 1000.4, soundId: 7, score: 0.93, hits: [] }

describe('pickupEvent', () => {
  it('records the assigned box on the epoch clock', () => {
    const box = { col: 2, row: 0, w: 2, h: 2, label: 'Mystery Cargo' }
    expect(pickupEvent({ kind: 'assigned', uid: 5, event: pickup }, 'Item_Up', box, 1793744800000)).toEqual({
      type: 'pickup',
      t: 1793744801000.4,
      sound: 'Item_Up',
      score: 0.93,
      outcome: 'assigned',
      reason: null,
      box: { col: 2, row: 0, w: 2, h: 2, label: 'Mystery Cargo' },
    })
  })

  it('records why a pickup was not assigned', () => {
    const e = pickupEvent({ kind: 'unassigned', reason: 'no-cursor', event: pickup }, 'Item_Up', null, 0)
    expect(e).toMatchObject({ outcome: 'unassigned', reason: 'no-cursor', box: null })
  })
})

describe('LiveEvents', () => {
  it('sends events to every listener until it unsubscribes', () => {
    const ev = new LiveEvents()
    const a: string[] = []
    const off = ev.on((e) => a.push(e.type))
    ev.emit({ type: 'near-miss', t: 1, sound: 'x', score: 0.7 })
    off()
    ev.emit({ type: 'near-miss', t: 2, sound: 'x', score: 0.7 })
    expect(a).toEqual(['near-miss'])
  })

  it('sends health and problems only when they change', () => {
    const ev = new LiveEvents()
    const seen: unknown[] = []
    ev.on((e) => seen.push(e))
    const h = { audio: { level: 'green', reason: 'a' }, screen: { level: 'green', reason: 'b' } }
    ev.state(10, h, [])
    ev.state(20, h, [])
    ev.state(30, { ...h, audio: { level: 'yellow', reason: 'audio.low' } }, [])
    ev.state(40, { ...h, audio: { level: 'yellow', reason: 'audio.low' } }, ['problem.noAudio'])
    expect(seen.map((e) => (e as { type: string; t: number }).type + (e as { t: number }).t)).toEqual([
      'health10',
      'problems10',
      'health30',
      'problems40',
    ])
  })

  it('gives a new listener the current health and problems', () => {
    const ev = new LiveEvents()
    ev.state(10, { audio: { level: 'gray', reason: 'screen.off' } }, ['problem.load'])
    const seen: string[] = []
    ev.on((e) => seen.push(e.type))
    expect(seen).toEqual(['health', 'problems'])
  })
})

describe('priceEvent', () => {
  it('records the box and the price written on it, at the frame time', () => {
    const e = priceEvent({ box: { col: 0, row: 4, w: 2, h: 2, label: 'Uncommon Mystery Cargo' }, gross: 270000, charged: 216000 }, 1794164123419)
    expect(e).toEqual({ type: 'price', t: 1794164123419, box: { col: 0, row: 4, w: 2, h: 2, label: 'Uncommon Mystery Cargo' }, gross: 270000, charged: 216000 })
  })
})

describe('session log (recording 2026-12-26-002258: a box kept a sound from before the recording)', () => {
  const item = (name: string) => ({ name }) as Item
  const names = (id: number) => ({ 1: 'Item_Misc_Big_Blunt_Up', 2: 'Item_Container_Big_Metal_Up' })[id] ?? String(id)
  const box = () => {
    const b = new TrackedBox(6, 1, 1, 2, false, { label: 'Mystery Cargo' })
    b.addHits([{ soundId: 1, score: 0.86 }])
    b.addHits([{ soundId: 1, score: 0.88 }, { soundId: 2, score: 0.84 }])
    b.ranking = { candidates: [{ item: item('Blowtorch'), pct: 66.66 }, { item: item('Portable Fuel Canister'), pct: 33.34 }], otherMaps: false }
    return b
  }

  it('a box carries every sound heard in it, how many times, and the list they give', () => {
    expect(boxSnapshot(box(), names, String)).toEqual({
      col: 6,
      row: 1,
      w: 1,
      h: 2,
      label: 'Mystery Cargo',
      picks: 2,
      sounds: [
        { sound: 'Item_Misc_Big_Blunt_Up', score: 0.87, n: 2 },
        { sound: 'Item_Container_Big_Metal_Up', score: 0.84, n: 1 },
      ],
      candidates: [
        { name: 'Blowtorch', pct: 66.7 },
        { name: 'Portable Fuel Canister', pct: 33.3 },
      ],
    })
  })

  it('the price, the priced list and the revealed item when the box has them', () => {
    const b = box()
    b.price = { gross: 70000, charged: null } as TrackedBox['price']
    b.pricedRanking = { candidates: [{ item: item('Blowtorch'), pct: 100 }], otherMaps: false }
    b.revealedItem = 42
    expect(boxSnapshot(b, names, (id) => `item ${id}`)).toMatchObject({
      price: { gross: 70000, charged: null },
      priced: [{ name: 'Blowtorch', pct: 100 }],
      revealed: 'item 42',
    })
  })

  it('a long list is cut to the first items', () => {
    const b = box()
    b.ranking = { candidates: Array.from({ length: 9 }, (_, i) => ({ item: item(`I${i}`), pct: 100 / 9 })), otherMaps: true }
    const snap = boxSnapshot(b, names, String)
    expect(snap.candidates).toHaveLength(LIST_ITEMS)
    expect(snap.otherMaps).toBe(true)
  })

  it('a pickup records every sound that entered it, and the box picks and list after it', () => {
    const b = box()
    const ev = { kind: 'pickup' as const, t: 10, soundId: 1, score: 0.88, hits: [{ soundId: 1, score: 0.88 }, { soundId: 2, score: 0.84 }] }
    expect(pickupEvent({ kind: 'assigned', uid: b.uid, event: ev }, 'Item_Misc_Big_Blunt_Up', b, 0, names)).toMatchObject({
      hits: [
        { sound: 'Item_Misc_Big_Blunt_Up', score: 0.88 },
        { sound: 'Item_Container_Big_Metal_Up', score: 0.84 },
      ],
      picks: 2,
      candidates: [
        { name: 'Blowtorch', pct: 66.7 },
        { name: 'Portable Fuel Canister', pct: 33.3 },
      ],
      box: { col: 6, row: 1, w: 1, h: 2, label: 'Mystery Cargo' },
    })
  })
})

