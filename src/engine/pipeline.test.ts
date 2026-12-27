import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FramePipeline, labelsNeeded, LABELS_FOR_VENDOR, SCAN_INTERVAL_MS, scanVendor, vendorByLabels } from './pipeline'
import { hasFixtures, readGray, fixturePath, readJson } from '../test-utils/fixtures'
import type { GridGeometry } from './vision/types'
import type { LabelModels } from './vision/label-reader'

describe.skipIf(!hasFixtures('frames', 'live_vendor_backpack.json'))('pipeline', () => {
  it('vendor search stays in the right half', () => {
    const gray = readGray('live_vendor_backpack')
    const wrong: GridGeometry = { x0: 193, y0: 190, pitch: 64, cols: 9, rows: 10 }
    for (const hint of [null, wrong]) {
      const found = scanVendor(gray, hint)
      expect(found).not.toBeNull()
      expect(found!.geometry.x0).toBeGreaterThanOrEqual(gray.w / 2)
    }
  })

  it('vendor search with the right hint keeps the hinted grid', () => {
    const gray = readGray('live_vendor_backpack')
    const right = readJson<{ right: { geometry: GridGeometry } }>(fixturePath('frames', 'live_vendor_backpack.json')).right.geometry
    const found = scanVendor(gray, right)!
    expect(Math.abs(found.geometry.x0 - right.x0)).toBeLessThanOrEqual(1)
    expect(Math.abs(found.geometry.pitch - right.pitch)).toBeLessThanOrEqual(1)
  })

  it('pipeline scans at most every 350 ms and looks for the cursor every frame', () => {
    const gray = readGray('live_vendor_backpack')
    const p = new FramePipeline()
    const results = [0, 100, 200, 300, 350, 400].map((t) => p.process(gray, t, null))
    expect(results.map((r) => r.scan !== undefined)).toEqual([true, false, false, false, true, false])
    expect(SCAN_INTERVAL_MS).toBe(350)
    expect(results.every((r) => r.mean > 0 && 'cursor' in r)).toBe(true)
  })

  it('finds the vendor on the first scan under a strong filter that lifts the darks (NVIDIA Vibrance, 2026-12-26-222412)', () => {
    // níveis medidos na gravação: preto 61, fundo 147, borda 218, texto 254 (sem filtro: 0, 16, 66, 191). O fundo claro
    // juntava o grid numa caixa só, a aba não era reconhecida e a curva só viria do vendedor já achado
    const src = readGray('live_vendor_backpack')
    const knots: [number, number][] = [[0, 61], [16, 147], [66, 218], [191, 254], [255, 255]]
    const lift = (v: number) => {
      let i = 1
      while (v > knots[i][0]) i++
      const [a0, b0] = knots[i - 1]
      const [a1, b1] = knots[i]
      return Math.round(b0 + ((v - a0) * (b1 - b0)) / (a1 - a0))
    }
    const gray = { w: src.w, h: src.h, data: src.data.map(lift) }
    const rgba = { w: gray.w, h: gray.h, data: new Uint8ClampedArray(gray.w * gray.h * 4) }
    for (let i = 0; i < gray.data.length; i++) rgba.data.set([gray.data[i], gray.data[i], gray.data[i], 255], i * 4)
    const models = JSON.parse(readFileSync('public/data/labels/en.json', 'utf8')) as LabelModels
    const r = new FramePipeline(models).process(gray, 0, null, rgba)
    expect(r.tab).toBe('purchase')
    expect(r.leveled).toBe(true)
    expect(r.scan!.boxes.length).toBeGreaterThan(10)
  })

  it('labels_come_with_the_scan', () => {
    const gray = readGray('live_vendor_backpack')
    const models: LabelModels = { version: 1, textLevel: 110, minScore: 0.6, margin: 0.1, models: [] }
    const p = new FramePipeline(models)
    const results = [0, 100, 350].map((t) => p.process(gray, t, null))
    expect(results.map((r) => r.labels.length > 0)).toEqual([true, false, true])
    expect(results[0].labels.some((r) => r.hasText)).toBe(true)
    expect(new FramePipeline().process(gray, 0, null).labels).toEqual([])
  })
})

describe('vendorByLabels', () => {
  const vendor: GridGeometry = { x0: 1255, y0: 190, pitch: 64, cols: 9, rows: 9 }
  const read = (n: number, unread = 0) => [
    ...Array.from({ length: n }, () => ({ label: 'Mystery Cargo' })),
    ...Array.from({ length: unread }, () => ({ label: null })),
  ]

  it('takes the screen as the vendor with enough mystery cargo categories read (tab not recognized)', () => {
    expect(vendorByLabels(read(LABELS_FOR_VENDOR), vendor)).toBe(true)
  })

  it('does not with fewer categories, however many boxes have unread text', () => {
    expect(vendorByLabels(read(LABELS_FOR_VENDOR - 1, 10), vendor)).toBe(false)
  })

  it('does not on a 10-column grid: the stash has items named like categories (recording 2026-12-25-014140)', () => {
    expect(vendorByLabels(read(6), { ...vendor, cols: 10 })).toBe(false)
  })
})

describe('labelsNeeded', () => {
  const vendor: GridGeometry = { x0: 1255, y0: 190, pitch: 64, cols: 9, rows: 9 }
  const stash: GridGeometry = { ...vendor, cols: 10 }

  it('reads the labels on the Purchase tab, whatever the columns', () => {
    expect(labelsNeeded('purchase', vendor)).toBe(true)
    expect(labelsNeeded('purchase', stash)).toBe(true)
  })

  it('reads them with no tab recognized on a vendor-wide grid: the categories can still make it the vendor', () => {
    expect(labelsNeeded(null, vendor)).toBe(true)
  })

  it('reads them without the color image (tab not looked for)', () => {
    expect(labelsNeeded(undefined, stash)).toBe(true)
  })

  it('skips them where the frame is turned down anyway: the Sell tab, and no tab on another grid (stash, 2026-12-25-014140)', () => {
    expect(labelsNeeded('sell', vendor)).toBe(false)
    expect(labelsNeeded(null, stash)).toBe(false)
  })
})
