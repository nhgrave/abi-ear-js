/** Calibração dos níveis de cinza pelo próprio grid, para filtros de imagem (NVIDIA Freestyle: brilho, contraste,
 * gama, exposição). Os limiares da visão são níveis absolutos medidos sem filtro (borda de caixa acima de 50, texto
 * acima de 110, fundo do tooltip até 10...). O grid continua sendo achado com filtro (é contraste local com
 * periodicidade); nele se medem o fundo da caixa, a borda e o texto do rótulo, e uma curva leva esses níveis aos de
 * referência. Sem filtro os níveis já são os de referência e a curva não é usada: a imagem fica como está.
 */
import type { Gray } from './image'
import type { GridGeometry } from './types'

/** Níveis medidos nas caixas com texto no rótulo: `black` o preto (piso), `bg` o fundo da caixa, `border` a borda de
 * cima, `text` o texto do rótulo; `cells` quantas caixas entraram na medida. */
export type Levels = { black: number; bg: number; border: number; text: number; cells: number }

/** Os níveis sem filtro (medianas em 126 quadros de 18 gravações; 80% deles com fundo 14–16, borda 66, texto 190–191). */
export const REFERENCE = { black: 0, bg: 16, border: 66, text: 191 }
// dentro disto, é a imagem sem filtro. A borda varia sozinha (90 com 4 caixas reveladas na gravação 2026-11-07-160851,
// com fundo, texto e preto na referência); um filtro de brilho, contraste, gama ou exposição tira o fundo do lugar
const TOLERANCE = { black: 4, bg: 3, border: 30, text: 27 }
const MIN_CELLS = 4 // caixas com texto para confiar na medida
const CRUSHED = 4 // fundo a menos disto do preto: o filtro esmagou os escuros

const hist = new Uint32Array(256)

/** Quantil `q` dos valores contados em `hist` (n no total). */
function quantile(n: number, q: number): number {
  const want = Math.min(n - 1, Math.floor(q * n))
  let acc = 0
  for (let v = 0; v < 256; v++) if ((acc += hist[v]) > want) return v
  return 255
}

function middle(a: number[]): number {
  const s = [...a].sort((x, y) => x - y)
  return s[s.length >> 1]
}

/** Mede os níveis nas células do grid cuja faixa do rótulo tem texto (pico bem acima da mediana da própria faixa):
 * nelas a linha de cima é borda de caixa e o canto de baixo é fundo. null com poucas células assim. */
export function measureLevels(gray: Gray, g: GridGeometry): Levels | null {
  const { w, h, data } = gray
  const p = g.pitch
  const cells: { bg: number; border: number; text: number; contrast: number }[] = []
  const lows: number[] = []
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const ox = Math.round(g.x0 + c * p)
      const oy = Math.round(g.y0 + r * p)
      if (oy < 3 || ox < 0 || oy + p >= h || ox + p >= w) continue
      // faixa do rótulo: mediana e o pico (quantil 0,97)
      hist.fill(0)
      let n = 0
      for (let y = Math.ceil(oy + 0.05 * p); y < oy + 0.3 * p; y++) {
        for (let x = Math.ceil(ox + 0.05 * p), i = y * w + x; x < ox + 0.75 * p; x++, i++) {
          hist[data[i]]++
          n++
        }
      }
      if (n === 0) continue
      const bandMid = quantile(n, 0.5)
      const text = quantile(n, 0.97)
      // fundo: faixa de baixo da célula, longe do ícone e do rótulo
      hist.fill(0)
      n = 0
      for (let y = Math.ceil(oy + 0.8 * p); y < oy + 0.93 * p; y++) {
        for (let x = Math.ceil(ox + 0.08 * p); x < ox + 0.92 * p; x += 2) {
          hist[data[y * w + x]]++
          n++
        }
      }
      if (n === 0) continue
      const bg = quantile(n, 0.5)
      lows.push(quantile(n, 0.1))
      // borda de cima: em cada coluna o pico a ±2 px da linha
      hist.fill(0)
      n = 0
      for (let x = Math.ceil(ox + 0.2 * p); x < ox + 0.8 * p; x++) {
        let v = 0
        for (let d = -2; d <= 2; d++) v = Math.max(v, data[(oy + d) * w + x])
        hist[v]++
        n++
      }
      if (n === 0) continue
      cells.push({ bg, border: quantile(n, 0.5), text, contrast: text - bandMid })
    }
  }
  if (cells.length === 0) return null
  const contrasts = cells.map((x) => x.contrast).sort((a, b) => a - b)
  const top = contrasts[Math.min(contrasts.length - 1, Math.floor(0.95 * contrasts.length))]
  const withText = cells.filter((x) => x.contrast >= 0.5 * top && x.border > x.bg && x.text > x.border)
  if (withText.length < MIN_CELLS) return null
  const sortedLows = [...lows].sort((a, b) => a - b)
  return {
    black: sortedLows[Math.min(sortedLows.length - 1, Math.floor(0.03 * sortedLows.length))],
    bg: middle(withText.map((x) => x.bg)),
    border: middle(withText.map((x) => x.border)),
    text: middle(withText.map((x) => x.text)),
    cells: withText.length,
  }
}

/** Os níveis são os da imagem sem filtro (dentro da tolerância). */
export function isReference(l: Levels): boolean {
  return (
    l.black <= TOLERANCE.black &&
    Math.abs(l.bg - REFERENCE.bg) <= TOLERANCE.bg &&
    Math.abs(l.border - REFERENCE.border) <= TOLERANCE.border &&
    Math.abs(l.text - REFERENCE.text) <= TOLERANCE.text
  )
}

/** Curva (tabela de 256) que leva os níveis medidos aos de referência, linear entre eles. Com os escuros esmagados
 * (fundo colado no preto) o preto não é ponto da curva: o fundo vai a 5 e o que está abaixo dele também. */
export function levelsLut(l: Levels): Uint8Array {
  const knots: [number, number][] =
    l.bg - l.black < CRUSHED
      ? [[l.bg, 5], [l.border, REFERENCE.border], [l.text, REFERENCE.text], [256, 256]]
      : [[l.black, REFERENCE.black], [l.bg, REFERENCE.bg], [l.border, REFERENCE.border], [l.text, REFERENCE.text], [256, 256]]
  const lut = new Uint8Array(256)
  for (let v = 0; v < 256; v++) {
    if (v <= knots[0][0]) {
      lut[v] = knots[0][1]
      continue
    }
    for (let i = 1; i < knots.length; i++) {
      if (v > knots[i][0]) continue
      const [a0, b0] = knots[i - 1]
      const [a1, b1] = knots[i]
      lut[v] = Math.min(255, Math.round(b0 + ((v - a0) * (b1 - b0)) / (a1 - a0)))
      break
    }
  }
  return lut
}

/** Aplica a curva no lugar, das colunas `x0` em diante (o worker só lê a metade direita da tela). */
export function applyLut(gray: Gray, lut: Uint8Array, x0 = 0): void {
  const { w, h, data } = gray
  for (let y = 0; y < h; y++) for (let i = y * w + x0, e = (y + 1) * w; i < e; i++) data[i] = lut[data[i]]
}

const WINDOW = 5 // medidas guardadas
const AGREE = 3 // medidas que bastam para ter curva (um tooltip ou um arrasto distorce uma medida solta)

/** A curva da sessão, pela mediana das últimas medidas na imagem original (sem a curva): null enquanto os níveis
 * são os de referência (sem filtro, a imagem não muda), e volta a null quando o filtro é desligado. */
export class LevelsTracker {
  private recent: Levels[] = []
  lut: Uint8Array | null = null

  /** Uma medida na imagem original; true se a curva mudou. */
  update(l: Levels | null): boolean {
    if (!l) return false
    this.recent.push(l)
    if (this.recent.length > WINDOW) this.recent.shift()
    if (this.recent.length < AGREE) return false
    const m: Levels = {
      black: middle(this.recent.map((x) => x.black)),
      bg: middle(this.recent.map((x) => x.bg)),
      border: middle(this.recent.map((x) => x.border)),
      text: middle(this.recent.map((x) => x.text)),
      cells: middle(this.recent.map((x) => x.cells)),
    }
    const next = isReference(m) ? null : levelsLut(m)
    const prev = this.lut
    if (next === null && prev === null) return false
    if (next && prev && next.every((v, i) => v === prev[i])) return false
    this.lut = next
    return true
  }
}
