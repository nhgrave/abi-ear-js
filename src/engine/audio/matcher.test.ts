import { beforeAll, describe, expect, it } from 'vitest'
import { SoundMatcher } from './matcher'
import { NOISE_HOP, NoiseTracker } from './noise'
import { bandNoise, whiteNoise } from './test-signals'
import { fixturePath, hasFixtures, readF32, readJson } from '../../test-utils/fixtures'

type MatcherGolden = {
  clips: Record<string, { peaks: Record<string, [number, number]>; match: [number, number][] }>
  refs: Record<string, number>
}

describe.skipIf(!hasFixtures('golden', 'matcher.json'))('SoundMatcher vs python golden', () => {
  let golden: MatcherGolden // lido no beforeAll: o corpo do describe roda mesmo quando ele é pulado
  let matcher: SoundMatcher

  beforeAll(() => {
    golden = readJson<MatcherGolden>(fixturePath('golden', 'matcher.json'))
    const merchant = readJson<{ sounds: { pickup: string; id: number }[] }>(fixturePath('merchant.json'))
    matcher = new SoundMatcher()
    for (const s of merchant.sounds) {
      matcher.addReference(s.id, readF32(fixturePath('sounds', `${s.pickup}.f32`)), s.pickup)
    }
  })

  it('reference lengths match python', () => {
    const lengths: Record<string, number> = {}
    for (const r of matcher.references) lengths[r.soundId] = r.samples.length
    expect(lengths).toEqual(golden.refs)
  })

  it('peaks match the python golden on every clip', () => {
    for (const [name, g] of Object.entries(golden.clips)) {
      const peaks = matcher.peaks(readF32(fixturePath('clips', `${name}.f32`)))
      expect([...peaks.keys()].sort()).toEqual(Object.keys(g.peaks).map(Number).sort())
      for (const [id, [score, index]] of Object.entries(g.peaks)) {
        const [s, i] = peaks.get(Number(id))!
        expect(Math.abs(s - score), `${name} #${id} nota`).toBeLessThanOrEqual(0.01)
        expect(Math.abs(i - index), `${name} #${id} índice`).toBeLessThanOrEqual(2)
      }
    }
  })

  it('match gives the same hits as python', () => {
    for (const [name, g] of Object.entries(golden.clips)) {
      const hits = matcher.match(readF32(fixturePath('clips', `${name}.f32`)))
      expect(hits.map((h) => h.soundId), name).toEqual(g.match.map(([id]) => id))
      hits.forEach((h, k) => expect(Math.abs(h.score - g.match[k]![1])).toBeLessThanOrEqual(0.01))
    }
  })

  // tempo depende da máquina: na CI (runner compartilhado) não vale como critério
  it.skipIf(!!process.env.CI)('peaks are fast enough for continuous listening', () => {
    const clip = readF32(fixturePath('clips', 'clock.f32')).subarray(0, 24000)
    matcher.peaks(clip) // aquece o cache de espectros e o JIT
    const t0 = performance.now()
    for (let i = 0; i < 5; i++) matcher.peaks(clip)
    const avg = (performance.now() - t0) / 5
    console.log(`peaks: ${avg.toFixed(1)} ms por chamada (0,5 s, ${matcher.references.length} referências)`)
    expect(avg).toBeLessThan(40)
  })
})

describe('SoundMatcher', () => {
  it('ignores silent references and clips shorter than the references', () => {
    const m = new SoundMatcher()
    m.addReference(1, new Float32Array(48000))
    expect(m.references).toHaveLength(0)
    const noise = Float32Array.from({ length: 20000 }, (_, i) => Math.sin(i * 0.9) * Math.cos(i * 0.013))
    m.addReference(2, noise)
    expect(m.peaks(new Float32Array(100)).size).toBe(0)
  })
})

describe('SoundMatcher with noise weights', () => {
  const ref = whiteNoise(14400, 0.3, 11) // 0,3 s, como as referências cortadas
  const place = (bed: Float32Array, at: number, gain: number) => {
    const x = bed.slice()
    for (let i = 0; i < ref.length; i++) x[at + i]! += ref[i]! * gain
    return x
  }
  const tracker = (bed: Float32Array) => {
    const t = new NoiseTracker()
    for (let i = 0; i + NOISE_HOP <= bed.length; i += NOISE_HOP) t.addHop(bed.subarray(i, i + NOISE_HOP))
    return t
  }

  it('recovers a sound under a constant hiss and keeps a clean one', () => {
    const m = new SoundMatcher()
    m.addReference(1, ref)
    const n = 4 * 48000
    const hiss = bandNoise(n, 0.08, 5, 3500, 5200)
    const quiet = whiteNoise(n, 0.002, 6)
    const bed = Float32Array.from(hiss, (v, i) => v + quiet[i]!)
    const at = 3 * 48000
    const clip = place(bed, at, 0.1).subarray(at - 4800, at + 19200)
    const plain = m.peaks(clip).get(1)![0]
    m.setWeights(tracker(bed).weights())
    const [weighted, index] = m.peaks(clip).get(1)!
    expect(plain).toBeLessThan(0.7)
    // a referência é branca: as faixas do chiado levam ~25% da energia dela, então o teto fica em ~0,87
    expect(weighted).toBeGreaterThan(0.8)
    expect(weighted - plain).toBeGreaterThan(0.15)
    expect(weighted).toBeLessThanOrEqual(1.0001)
    expect(Math.abs(index - 4800)).toBeLessThanOrEqual(2)

    // sem chiado, o peso de um fundo branco não muda a nota
    const clean = place(quiet, at, 0.1).subarray(at - 4800, at + 19200)
    m.setWeights(null)
    const cleanPlain = m.peaks(clean).get(1)![0]
    m.setWeights(tracker(quiet).weights())
    expect(Math.abs(m.peaks(clean).get(1)![0] - cleanPlain)).toBeLessThan(0.03)
  })

  it('does not lift unrelated noise to a match', () => {
    const m = new SoundMatcher()
    m.addReference(1, ref)
    const n = 4 * 48000
    const hiss = bandNoise(n, 0.08, 7, 3500, 5200)
    const other = whiteNoise(n, 0.05, 8) // outro som qualquer, forte
    const bed = Float32Array.from(hiss, (v, i) => v + 0.04 * other[i]!)
    m.setWeights(tracker(bed).weights())
    const clip = Float32Array.from(bed.subarray(2 * 48000, 2 * 48000 + 24000), (v, i) => v + other[i]!)
    expect(m.peaks(clip).get(1)![0]).toBeLessThan(0.3)
  })
})
