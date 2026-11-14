import { describe, expect, it } from 'vitest'
import { NOISE_HOP, NoiseTracker, bandOf, NOISE_BANDS } from './noise'
import { SAMPLE_RATE } from './filter'
import { bandNoise, whiteNoise } from './test-signals'

function feedHops(t: NoiseTracker, x: Float32Array) {
  for (let i = 0; i + NOISE_HOP <= x.length; i += NOISE_HOP) t.addHop(x.subarray(i, i + NOISE_HOP))
}

describe('NoiseTracker', () => {
  it('has no weights before two seconds of audio', () => {
    const t = new NoiseTracker()
    feedHops(t, whiteNoise(SAMPLE_RATE, 0.01, 1))
    expect(t.weights()).toBeNull()
  })

  it('has no weights on digital silence', () => {
    const t = new NoiseTracker()
    feedHops(t, new Float32Array(5 * SAMPLE_RATE))
    expect(t.weights()).toBeNull()
  })

  it('weighs down the bands of a constant hiss', () => {
    const t = new NoiseTracker()
    const x = whiteNoise(5 * SAMPLE_RATE, 0.001, 3)
    const hiss = bandNoise(x.length, 0.02, 4, 4400, 5200)
    for (let i = 0; i < x.length; i++) x[i]! += hiss[i]!
    feedHops(t, x)
    const w = t.weights()!
    expect(w).not.toBeNull()
    expect(w.length).toBe(NOISE_BANDS)
    const mean = w.reduce((a, b) => a + b, 0) / w.length
    expect(mean).toBeCloseTo(1, 6)
    expect(w[bandOf(4800)]!).toBeLessThan(0.05 * w[bandOf(2000)]!)
    expect(w[bandOf(7000)]!).toBeGreaterThan(0.5 * w[bandOf(2000)]!)
  })

  it('ignores short loud sounds (pickups) when estimating the floor', () => {
    const t = new NoiseTracker()
    const x = whiteNoise(6 * SAMPLE_RATE, 0.001, 5)
    // um "som de pegar" de 0,2 s a cada 1,5 s na faixa de 3 kHz
    for (let s = 0.5; s < 6; s += 1.5) {
      const burst = bandNoise(Math.round(0.2 * SAMPLE_RATE), 0.05, Math.round(s * 10), 2800, 3200)
      x.set(burst, Math.round(s * SAMPLE_RATE))
    }
    feedHops(t, x)
    const w = t.weights()!
    expect(w[bandOf(3000)]!).toBeGreaterThan(0.5 * w[bandOf(2000)]!)
  })
})
