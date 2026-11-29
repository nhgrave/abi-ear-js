/** Ruído de fundo por faixa de frequência, para o pré-branqueamento da comparação dos sons.
 *
 * Na gravação 2026-11-13-202426 um chiado contínuo em 3,5–5,2 kHz (~15 dB acima do fundo das outras gravações)
 * derrubou a NCC dos sons de pegar de ~0,93 para ~0,75 e deixou 34 pegadas abaixo do limite de 0,7. Dar a cada
 * faixa um peso inverso ao ruído dela (filtro casado em ruído colorido) devolve o som a ~0,85 e quase não muda as
 * gravações sem chiado. O piso é o percentil 20 de cada faixa nos últimos 10 s: sons de pegar, curtos, ficam fora. */
import FFT from 'fft.js'
import { BAND_HZ, SAMPLE_RATE } from './filter'

export const NOISE_BAND_HZ = 100
export const NOISE_BANDS = Math.ceil((BAND_HZ[1] - BAND_HZ[0]) / NOISE_BAND_HZ)
export const NOISE_HOP = Math.round(0.1 * SAMPLE_RATE) // o passo da escuta
export const NOISE_HISTORY = 100 // 10 s de passos
export const NOISE_MIN_HISTORY = 20 // 2 s antes de valer
export const NOISE_PERCENTILE = 0.2
export const NOISE_SILENCE = 1e-14 // potência média por amostra numa faixa: abaixo disso é silêncio digital
export const NOISE_FLOOR_RATIO = 1e-3 // o peso de uma faixa sem ruído fica limitado (ruído mínimo = 1e-3 × o maior)
const NFFT = 8192

/** Faixa (0..NOISE_BANDS-1) de uma frequência; fora da banda do filtro, a da ponta. */
export function bandOf(hz: number): number {
  return Math.min(NOISE_BANDS - 1, Math.max(0, Math.floor((hz - BAND_HZ[0]) / NOISE_BAND_HZ)))
}

/** Potência média de cada faixa de `x` (janela de Hann, FFT de `nfft` com zeros). */
export function bandPowers(x: ArrayLike<number>, nfft: number, fft: FFT): Float64Array {
  const n = Math.min(x.length, nfft)
  const input = fft.createComplexArray()
  for (let i = 0; i < n; i++) input[2 * i] = x[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(n - 1, 1)))
  const out = fft.createComplexArray()
  fft.transform(out, input)
  const p = new Float64Array(NOISE_BANDS)
  const count = new Float64Array(NOISE_BANDS)
  for (let k = 1; k < nfft / 2; k++) {
    const hz = (k * SAMPLE_RATE) / nfft
    if (hz < BAND_HZ[0] || hz >= BAND_HZ[1]) continue
    const b = bandOf(hz)
    p[b] += out[2 * k]! * out[2 * k]! + out[2 * k + 1]! * out[2 * k + 1]!
    count[b]++
  }
  // por bin e por amostra (Hann: soma dos quadrados ~ 3n/8), para o limiar de silêncio não depender de n
  for (let b = 0; b < NOISE_BANDS; b++) p[b] = count[b] ? p[b]! / count[b]! / ((3 * n) / 8) : 0
  return p
}

export class NoiseTracker {
  private fft = new FFT(NFFT)
  private history: Float64Array[] = []
  private next = 0 // posição circular no histórico

  /** Um passo de áudio (até 8192 amostras, normalmente 0,1 s). */
  addHop(x: ArrayLike<number>): void {
    const p = bandPowers(x, NFFT, this.fft)
    if (this.history.length < NOISE_HISTORY) this.history.push(p)
    else this.history[this.next] = p
    this.next = (this.next + 1) % NOISE_HISTORY
  }

  /** Piso de ruído de cada faixa (percentil 20 do histórico), ou null com menos de 2 s. */
  floor(): Float64Array | null {
    const h = this.history
    if (h.length < NOISE_MIN_HISTORY) return null
    const out = new Float64Array(NOISE_BANDS)
    const col = new Float64Array(h.length)
    const k = Math.floor(NOISE_PERCENTILE * (h.length - 1))
    for (let b = 0; b < NOISE_BANDS; b++) {
      for (let i = 0; i < h.length; i++) col[i] = h[i]![b]!
      col.sort()
      out[b] = col[k]!
    }
    return out
  }

  /** Peso de cada faixa (média 1) = 1 / ruído, ou null sem histórico ou em silêncio digital. */
  weights(): Float64Array | null {
    const n = this.floor()
    if (!n) return null
    let max = 0
    for (const v of n) max = Math.max(max, v)
    if (!(max > NOISE_SILENCE)) return null
    const w = new Float64Array(NOISE_BANDS)
    let sum = 0
    for (let b = 0; b < NOISE_BANDS; b++) sum += w[b] = 1 / (n[b]! + NOISE_FLOOR_RATIO * max)
    for (let b = 0; b < NOISE_BANDS; b++) w[b] = (w[b]! * NOISE_BANDS) / sum
    return w
  }
}
