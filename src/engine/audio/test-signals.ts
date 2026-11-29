/** Sinais de teste do áudio (só para os testes). */
import { SAMPLE_RATE } from './filter'

/** Ruído branco determinístico (LCG). */
export function whiteNoise(n: number, amp: number, seed: number): Float32Array {
  let s = seed
  return Float32Array.from({ length: n }, () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return ((s / 2 ** 32) * 2 - 1) * amp
  })
}

/** Ruído só entre `lo` e `hi` Hz (máscara na FFT), como o chiado de 3,5–5,2 kHz da gravação 2026-11-13-202426. */
export function bandNoise(n: number, amp: number, seed: number, lo: number, hi: number): Float32Array {
  const out = new Float32Array(n)
  // soma de senoides com fase aleatória nas frequências da faixa: simples e sem depender de FFT de tamanho n
  let s = seed + 17
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const step = 10
  for (let f = lo; f < hi; f += step) {
    const ph = rand() * 2 * Math.PI
    const w = (2 * Math.PI * f) / SAMPLE_RATE
    for (let i = 0; i < n; i++) out[i] += Math.sin(w * i + ph)
  }
  let sq = 0
  for (const v of out) sq += v * v
  const k = amp / Math.sqrt(sq / n)
  for (let i = 0; i < n; i++) out[i] = out[i]! * k
  return out
}
