/** Preço da caixa no tooltip do vendedor ("216.000 270.000", o segundo riscado quando há desconto). O tooltip tem o
 * nome da categoria, a linha do preço (ícone da moeda e um ou dois números) e "F Adicionar ao Carrinho". Os dígitos
 * são lidos com modelos montados das gravações (`price-models.build.test.ts`), como os rótulos: máscara binária do
 * glifo e correlação normalizada com a média das amostras de cada dígito.
 *
 * Medidas da gravação 2026-11-07-160851 (1080p, célula de 64 px): linha do preço com 13 px de altura, dígitos com
 * ~7 px de largura e 1–3 px entre eles, 5–6 px entre os dois números, ponto de milhar com 2 px de altura, moeda com
 * ~18 px de largura; o riscado é uma linha da imagem atravessando o número inteiro. */
import type { Gray } from './image'
import type { TitleModels } from './tooltip-title'

export type Rect = [x0: number, y0: number, x1: number, y1: number] // px da tela, [x0, x1) x [y0, y1)

export type DigitModels = {
  version: 1
  textLevel: number
  glyphW: number
  glyphH: number
  minScore: number
  margin: number
  digits: { digit: number; mask: string }[] // máscara média, glyphW x glyphH bytes 0–255 em base64
  /** Modelos do nome da categoria no alto do tooltip (`tooltip-title.ts`), opcionais: sem eles o preço vale só com o
   * cursor parado na caixa. */
  titles?: TitleModels
}

/** Preço bruto (o da pool; o riscado quando há desconto) e o cobrado, se diferente. */
export type PriceReading = { gross: number; charged: number | null }

export const GLYPH_W = 12
export const GLYPH_H = 16
const SEPARATOR_MAX_H = 0.4 // glifo mais baixo que isso (fração da altura da linha) é ponto ou vírgula de milhar
const WIDE = 0.95 // glifo mais largo que isso (fração da altura da linha) não é dígito: a moeda, por exemplo
const GROUP_GAP = 0.35 // vão maior que isso (fração da altura da linha) separa um número do outro
const STRIKE_RUN = 1.5 // trecho aceso numa linha da imagem maior que isso (fração da altura) é o traço do riscado
const MIN_LINE = 0.1 // linha de texto mais baixa que isso (fração da célula) é ruído
const MIN_DIGITS = 4 // os preços da base vão de 6.000 a 550.000

export type Line = { y0: number; y1: number }
type Blob = { x0: number; x1: number; top: number; bottom: number }

/** Linhas de texto do retângulo: sequências de linhas da imagem com pelo menos 2 px acesos. */
export function textLines(gray: Gray, rect: Rect, pitch: number, level: number): Line[] {
  const [x0, y0, x1, y1] = clip(gray, rect)
  const lines: Line[] = []
  let start = -1
  for (let y = y0; y <= y1; y++) {
    let n = 0
    if (y < y1) for (let x = x0, i = y * gray.w + x0; x < x1 && n < 2; x++, i++) if (gray.data[i] >= level) n++
    if (n >= 2 && start < 0) start = y
    if (n < 2 && start >= 0) {
      if (y - start >= MIN_LINE * pitch) lines.push({ y0: start, y1: y })
      start = -1
    }
  }
  return lines
}

export function clip(gray: Gray, [x0, y0, x1, y1]: Rect): Rect {
  return [Math.max(0, Math.round(x0)), Math.max(0, Math.round(y0)), Math.min(gray.w, Math.round(x1)), Math.min(gray.h, Math.round(y1))]
}

/** A linha em binário (1 = aceso), sem o traço do riscado. */
function lineMask(gray: Gray, rect: Rect, line: Line, level: number): { mask: Uint8Array; w: number; h: number; x0: number } {
  const [x0, , x1] = clip(gray, rect)
  const w = x1 - x0
  const h = line.y1 - line.y0
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = gray.data[(line.y0 + y) * gray.w + x0 + x] >= level ? 1 : 0
  // riscado: um trecho aceso bem mais longo que um dígito numa linha da imagem
  const strike = STRIKE_RUN * h
  for (let y = 0; y < h; y++) {
    let run = 0
    for (let x = 0; x <= w; x++) {
      if (x < w && mask[y * w + x]) {
        run++
        continue
      }
      if (run >= strike) for (let k = x - run; k < x; k++) mask[y * w + k] = 0
      run = 0
    }
  }
  return { mask, w, h, x0 }
}

/** Blocos de colunas com algum pixel aceso, com a altura do que há neles. */
function blobs(mask: Uint8Array, w: number, h: number): Blob[] {
  const out: Blob[] = []
  let cur: Blob | null = null
  for (let x = 0; x <= w; x++) {
    let top = -1
    let bottom = -1
    if (x < w) for (let y = 0; y < h; y++) if (mask[y * w + x]) (top < 0 && (top = y), (bottom = y))
    if (top >= 0) {
      if (!cur) cur = { x0: x, x1: x + 1, top, bottom }
      else ((cur.x1 = x + 1), (cur.top = Math.min(cur.top, top)), (cur.bottom = Math.max(cur.bottom, bottom)))
    } else if (cur) {
      out.push(cur)
      cur = null
    }
  }
  return out
}

/** O glifo na escala do modelo: a faixa dos dígitos da linha (`top`..`bottom`, sem a vírgula que desce abaixo
 * deles) numa janela de 0,75 x a altura dela, centrada no bloco (o "1" continua estreito), média de área para
 * GLYPH_W x GLYPH_H. */
function glyphMask(mask: Uint8Array, w: number, h: number, b: Blob, top: number, bottom: number): Float32Array {
  const bh = bottom - top + 1
  const ww = Math.max(b.x1 - b.x0, 0.75 * bh)
  const cx = (b.x0 + b.x1) / 2
  const sx = cx - ww / 2
  const out = new Float32Array(GLYPH_W * GLYPH_H)
  for (let gy = 0; gy < GLYPH_H; gy++) {
    const ya = top + (gy * bh) / GLYPH_H
    const yb = top + ((gy + 1) * bh) / GLYPH_H
    for (let gx = 0; gx < GLYPH_W; gx++) {
      const xa = sx + (gx * ww) / GLYPH_W
      const xb = sx + ((gx + 1) * ww) / GLYPH_W
      let sum = 0
      let n = 0
      for (let y = Math.floor(ya); y < Math.ceil(yb); y++) {
        for (let x = Math.floor(xa); x < Math.ceil(xb); x++) {
          n++
          if (x >= b.x0 && x < b.x1 && y >= 0 && y < h) sum += mask[y * w + x]
        }
      }
      out[gy * GLYPH_W + gx] = n ? sum / n : 0
    }
  }
  return out
}

/** As linhas de texto do tooltip da segunda em diante (a primeira é o nome da categoria); cada linha como os seus
 * números, e cada número como as máscaras dos seus dígitos, sem separador de milhar e sem riscado. Blocos largos
 * demais para um dígito (a moeda) separam números e ficam de fora. */
export function priceGlyphs(gray: Gray, rect: Rect, pitch: number, textLevel: number): Float32Array[][][] {
  const lines = textLines(gray, rect, pitch, textLevel)
  return lines.slice(1).map((line) => {
    const { mask, w, h } = lineMask(gray, rect, line, textLevel)
    const groups: Float32Array[][] = []
    let cur: Float32Array[] = []
    let lastX1 = -Infinity
    const close = () => {
      if (cur.length) groups.push(cur)
      cur = []
    }
    const all = blobs(mask, w, h)
    // faixa dos dígitos: os blocos altos (não o separador), sem a vírgula que desce abaixo deles
    const tall = all.filter((b) => b.bottom - b.top + 1 >= SEPARATOR_MAX_H * h && b.x1 - b.x0 <= WIDE * h)
    if (tall.length === 0) return []
    const top = Math.min(...tall.map((b) => b.top))
    const bottom = Math.max(...tall.map((b) => b.bottom))
    const dh = bottom - top + 1
    for (const b of all) {
      if (b.x0 - lastX1 > GROUP_GAP * dh) close()
      lastX1 = b.x1
      if (b.x1 - b.x0 > WIDE * dh) {
        close()
        continue
      }
      if (b.bottom - b.top + 1 < SEPARATOR_MAX_H * dh) continue // ponto ou vírgula de milhar
      cur.push(glyphMask(mask, w, h, b, top, bottom))
    }
    close()
    return groups
  })
}

export function encode(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Modelo de cada dígito: a média das amostras. */
export function buildDigitModels(samples: { digit: number; mask: Float32Array }[], opts: { textLevel: number; minScore: number; margin: number }): DigitModels {
  const digits: { digit: number; mask: string }[] = []
  for (let d = 0; d <= 9; d++) {
    const own = samples.filter((s) => s.digit === d)
    if (own.length === 0) continue
    const bytes = new Uint8Array(GLYPH_W * GLYPH_H)
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round((own.reduce((a, s) => a + s.mask[i], 0) / own.length) * 255)
    digits.push({ digit: d, mask: encode(bytes) })
  }
  return { version: 1, textLevel: opts.textLevel, glyphW: GLYPH_W, glyphH: GLYPH_H, minScore: opts.minScore, margin: opts.margin, digits }
}

const decoded = new WeakMap<DigitModels, { digit: number; t: Float32Array }[]>()

function templates(models: DigitModels): { digit: number; t: Float32Array }[] {
  let out = decoded.get(models)
  if (!out) {
    out = models.digits.map(({ digit, mask }) => {
      const bin = atob(mask)
      const t = new Float32Array(bin.length)
      for (let i = 0; i < bin.length; i++) t[i] = bin.charCodeAt(i) / 255
      return { digit, t }
    })
    decoded.set(models, out)
  }
  return out
}

export function ncc(a: Float32Array, b: Float32Array): number {
  const n = a.length
  let sa = 0
  let sb = 0
  let saa = 0
  let sbb = 0
  let sab = 0
  for (let i = 0; i < n; i++) {
    sa += a[i]
    sb += b[i]
    saa += a[i] * a[i]
    sbb += b[i] * b[i]
    sab += a[i] * b[i]
  }
  const va = saa - (sa * sa) / n
  const vb = sbb - (sb * sb) / n
  return va > 0 && vb > 0 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : 0
}

/** O dígito do glifo, ou null se nenhum bate o bastante ou dois batem parecido. */
function classify(glyph: Float32Array, models: DigitModels): number | null {
  let best = { digit: -1, s: -Infinity }
  let second = -Infinity
  for (const { digit, t } of templates(models)) {
    const s = ncc(glyph, t)
    if (s > best.s) {
      second = best.s
      best = { digit, s }
    } else if (s > second) second = s
  }
  return best.s >= models.minScore && best.s - second >= models.margin ? best.digit : null
}

/** O preço do tooltip, ou null se não há linha de preço legível. A linha do preço é a primeira, depois do nome, em
 * que todo número vira dígitos; com dois números, o bruto é o maior (o riscado) e o outro é o cobrado. */
export function readPrice(gray: Gray, rect: Rect, pitch: number, models: DigitModels): PriceReading | null {
  for (const groups of priceGlyphs(gray, rect, pitch, models.textLevel)) {
    if (groups.length === 0 || groups.length > 2) continue
    const numbers: number[] = []
    for (const g of groups) {
      const digits = g.map((glyph) => classify(glyph, models))
      if (digits.some((d) => d === null) || digits.length < MIN_DIGITS) break
      numbers.push(Number(digits.join('')))
    }
    if (numbers.length !== groups.length) continue
    const gross = Math.max(...numbers)
    const charged = numbers.length === 2 && Math.min(...numbers) < gross ? Math.min(...numbers) : null
    return { gross, charged }
  }
  return null
}
