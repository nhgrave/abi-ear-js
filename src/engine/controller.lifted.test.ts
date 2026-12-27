import { beforeEach, describe, expect, it } from 'vitest'
import { Controller } from './controller'
import { Dataset } from './data/dataset'
import type { FrameResult } from './pipeline'
import type { BoxRect, GridGeometry, GridScan } from './vision/types'
import { fixturePath, hasFixtures, readJson } from '../test-utils/fixtures'

// Gravação 2026-11-13-202426: com um chiado no áudio, pegadas reais ficavam em 0,55–0,69 (abaixo do limite de 0,7).
// A caixa levantada fica vermelha 130–290 ms antes do instante do som: isso confirma a pegada.
const GEOM: GridGeometry = { x0: 0, y0: 0, pitch: 64, cols: 9, rows: 6 }
const rect = (col: number, row: number, w: number, h: number): BoxRect => ({ col, row, w, h, clipped: false })
const SCAN: GridScan = { geometry: GEOM, boxes: [rect(7, 1, 1, 2), rect(0, 0, 2, 2)], uncertain: new Set(), overlays: [] }
const ON_7_1: [number, number] = [7 * 64 + 10, 64 + 10]
const RED_7_1: [number, number][] = [[7 * 64 + 32, 64 + 32], [7 * 64 + 32, 128 + 32]]
const RED_0_0: [number, number][] = [[32, 32]]

const frame = (t: number, red: [number, number][], scan?: GridScan): FrameResult => ({
  t,
  scan,
  mean: 40,
  cursor: { t, x: ON_7_1[0], y: ON_7_1[1], score: 0.95 },
  labels: [],
  red,
})
const miss = (t: number, score = 0.6) => ({ kind: 'near-miss' as const, t, soundId: 31, score })

describe.skipIf(!hasFixtures('merchant.json'))('controller: pickup confirmed by the lifted box', () => {
  let c: Controller
  /** Quadros a cada 100 ms de `from` a `to`; vermelho na caixa nos instantes em `redAt` (±50 ms). */
  const frames = (from: number, to: number, redAt: number[], red = RED_7_1) => {
    const out = []
    for (let t = from; t <= to; t += 100) {
      const lit = redAt.some((r) => Math.abs(t - r) <= 50)
      out.push(...c.confirmLifted(t))
      c.onFrame(frame(t, lit ? red : [], (t - from) % 400 === 0 ? SCAN : undefined)) // varredura a cada 400 ms
    }
    return out
  }
  beforeEach(() => {
    c = new Controller(new Dataset(readJson(fixturePath('merchant.json'))))
    c.setProfile(5)
  })

  it('a near miss with the box flashing red before it becomes a pickup of that box', () => {
    c.onNearMiss(miss(10_000))
    const out = frames(8_000, 11_200, [9_800])
    expect(out).toHaveLength(1)
    const box = c.session.boxAtScreen(...ON_7_1)!
    expect(out[0]).toMatchObject({ kind: 'assigned', uid: box.uid, event: { t: 10_000, soundId: 31, lifted: true } })
    expect(box.picks).toBe(1)
    expect(box.hits()).toEqual([{ soundId: 31, score: 0.6 }])
  })

  it('a near miss heard before Clear is not confirmed in the new session', () => {
    frames(8_000, 9_900, [9_800])
    c.onNearMiss(miss(10_000))
    c.clear()
    expect(frames(10_000, 11_200, [])).toHaveLength(0)
  })

  it('waits for the frames after the sound before deciding', () => {
    c.onNearMiss(miss(10_000))
    expect(frames(8_000, 10_500, [9_800])).toHaveLength(0)
    expect(frames(10_600, 11_200, [])).toHaveLength(1)
  })

  it('no red, red on another box, or a weak score: not a pickup', () => {
    c.onNearMiss(miss(10_000))
    expect(frames(8_000, 11_200, [])).toHaveLength(0)
    c.onNearMiss(miss(20_000))
    expect(frames(18_000, 21_200, [19_800], RED_0_0)).toHaveLength(0)
    c.onNearMiss(miss(30_000, 0.48))
    expect(frames(28_000, 31_200, [29_800])).toHaveLength(0)
    expect(c.session.boxAtScreen(...ON_7_1)!.picks).toBe(0)
  })

  it('a box that is red all the time (red rarity background) does not confirm', () => {
    c.onNearMiss(miss(10_000))
    const always = Array.from({ length: 40 }, (_, i) => 8_000 + i * 100)
    expect(frames(8_000, 11_200, always)).toHaveLength(0)
  })

  it('repeated quick lifts of the same box each confirm (red flashes between frames without red)', () => {
    for (const t of [10_000, 10_500, 11_000]) c.onNearMiss(miss(t))
    expect(frames(8_000, 12_500, [9_800, 10_300, 10_800])).toHaveLength(3)
    expect(c.session.boxAtScreen(...ON_7_1)!.picks).toBe(3)
  })

  it('a near miss next to a heard pickup is the same sound: not counted twice', () => {
    c.onNearMiss(miss(10_000))
    frames(8_000, 10_600, [9_800])
    c.onPickup({ kind: 'pickup', t: 10_050, soundId: 31, score: 0.8, hits: [{ soundId: 31, score: 0.8 }] })
    expect(frames(10_700, 11_500, [])).toHaveLength(0)
    expect(c.session.boxAtScreen(...ON_7_1)!.picks).toBe(1)
  })
})
