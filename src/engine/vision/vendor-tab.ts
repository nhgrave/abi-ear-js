/** A aba ativa do vendedor, pela cor: só a tela do vendedor tem, logo acima do grid, a barra "Purchase | Sell" com a
 * aba ativa em marrom-alaranjado (a inativa é cinza escuro). Não depende do idioma: é a posição e a cor da aba. O
 * armazém, o saque e o inventário não têm essa barra; o Sell (Recycling Station) tem a aba da direita ativa. */
import type { GridGeometry } from './types'

export type VendorTab = 'purchase' | 'sell' | null
/** Quadro em cores. `x0`: coluna da tela onde a imagem começa (o worker lê só a metade direita); `w` é a largura
 * da imagem, não a da tela. */
export type Rgba = { w: number; h: number; data: Uint8ClampedArray | Uint8Array; x0?: number }

// a barra fica acima do grid, depois do cabeçalho "Mysterious Supplies" do Field Merchant, da linha do chat
// "<jogador> spent N Koen..." (quando há) e da primeira linha do grid escondida pela rolagem (o grid lido começa na
// primeira linha inteira): na gravação 2026-11-14-015044 o topo da barra ficou 2,1 células acima do grid, até ~2,6
const BAND_TOP = 2.8 // células acima do topo do grid
const BAND_BOTTOM = 0.1
const ACTIVE = 0.8 // fração mínima de pixels quentes numa linha da metade ativa (a aba é lisa)
const INACTIVE = 0.2 // fração máxima na outra metade, na mesma linha

/** Marrom-alaranjado da aba ativa (40/21/11 no Purchase e no Sell); o cinza da inativa é 15/17/17. O verde acima do
 * azul separa do vermelho dos fundos de arma do armazém (32/9/15); o vermelho bem acima do verde, do dourado dos
 * fundos de raridade (45/36/17). */
export function warm(r: number, g: number, b: number): boolean {
  return r >= 25 && r >= 1.5 * g && g >= 1.4 * b
}

/** Fração de pixels quentes em cada metade da largura do grid, linha a linha na faixa acima dele. */
export function tabRows(img: Rgba, g: GridGeometry): { y: number; left: number; right: number }[] {
  const p = g.pitch
  const mid = g.x0 + (g.cols * p) / 2
  const halves: [number, number][] = [
    [g.x0 + 0.6 * p, mid - 0.4 * p],
    [mid + 0.4 * p, g.x0 + g.cols * p - 0.6 * p],
  ]
  const ox = img.x0 ?? 0
  const rows: { y: number; left: number; right: number }[] = []
  const ya = Math.max(0, Math.round(g.y0 - BAND_TOP * p))
  const yb = Math.min(img.h, Math.round(g.y0 - BAND_BOTTOM * p))
  for (let y = ya; y < yb; y++) {
    let left = 0
    let right = 0
    for (let side = 0; side < 2; side++) {
      const [xa, xb] = halves[side]
      const a = Math.max(ox, Math.round(xa))
      const b = Math.min(ox + img.w, Math.round(xb))
      let n = 0
      for (let x = a; x < b; x++) {
        const i = (y * img.w + x - ox) * 4
        if (warm(img.data[i], img.data[i + 1], img.data[i + 2])) n++
      }
      if (side === 0) left = b > a ? n / (b - a) : 0
      else right = b > a ? n / (b - a) : 0
    }
    rows.push({ y, left, right })
  }
  return rows
}

/** 'purchase' ou 'sell' quando alguma linha acima do grid tem uma metade quente e a outra não; senão a regra
 * relativa (filtros de imagem); senão null. */
export function vendorTab(img: Rgba, g: GridGeometry): VendorTab {
  let purchase = 0
  let sell = 0
  for (const r of tabRows(img, g)) {
    if (r.left >= ACTIVE && r.right <= INACTIVE) purchase++
    else if (r.right >= ACTIVE && r.left <= INACTIVE) sell++
  }
  const min = minRows(g)
  if (purchase >= min && purchase > sell) return 'purchase'
  if (sell >= min && sell > purchase) return 'sell'
  return relativeTab(img, g)
}

const minRows = (g: GridGeometry) => Math.max(2, Math.round(0.1 * g.pitch)) // algumas linhas, não um traço solto

// Regra relativa, para quando um filtro de imagem (NVIDIA Freestyle: brilho, contraste, gama, saturação, tom) tira a
// aba ativa da cor esperada: as duas metades da barra são lisas, a ativa é a mais clara (o canal maior, 40 contra 17
// sem filtro) e a mais quente (vermelho menos azul, 29 contra -2), ou as duas sem cor (filtro preto e branco). O
// cabeçalho contínuo do saque ("Nearby Items") é quente nas duas metades: não passa.
const REL_DIFF = 8 // diferença mínima entre as medianas do canal maior das duas metades
const REL_UNIFORM = 0.8 // fração mínima dos pixels de cada metade perto da mediana dela (a aba é lisa)
const REL_WARMER = 6 // quanto a ativa é mais quente que a outra (31 sem filtro, 15 com a saturação pela metade)
const REL_GRAY = 3 // vermelho menos azul até isto nas duas metades: imagem sem cor
export const VENDOR_COLS = 9 // o grid do vendedor; o armazém tem 10 colunas (linhas de itens dourados acima dele passavam)
const REL_RUN = [0.25, 0.7] // a aba é uma faixa de ~0,44 célula de altura (28 px numa célula de 64)
const REL_GAP = 0.3 // vão máximo dentro da faixa, em células (as linhas do texto da aba não passam)

type HalfStats = { med: number; uniform: number; warm: number }

function halfStats(img: Rgba, y: number, xa: number, xb: number, hist: Uint32Array): HalfStats | null {
  const ox = img.x0 ?? 0
  const a = Math.max(ox, Math.round(xa))
  const b = Math.min(ox + img.w, Math.round(xb))
  const n = b - a
  if (n <= 0) return null
  hist.fill(0)
  let warm = 0
  for (let x = a; x < b; x++) {
    const i = (y * img.w + x - ox) * 4
    const r = img.data[i]
    const gg = img.data[i + 1]
    const bb = img.data[i + 2]
    hist[Math.max(r, gg, bb)]++
    warm += r - bb
  }
  let acc = 0
  let med = 0
  for (let v = 0; v < 256; v++) if ((acc += hist[v]) * 2 >= n) {
    med = v
    break
  }
  const tol = Math.max(4, Math.round(0.2 * med))
  let near = 0
  for (let v = Math.max(0, med - tol); v <= Math.min(255, med + tol); v++) near += hist[v]
  return { med, uniform: near / n, warm: warm / n }
}

/** A metade ativa pela diferença entre as duas, sem cor fixa: lisas, a ativa mais clara e não mais fria. */
export function relativeTab(img: Rgba, g: GridGeometry): VendorTab {
  if (g.cols !== VENDOR_COLS) return null
  const p = g.pitch
  const mid = g.x0 + (g.cols * p) / 2
  const hist = new Uint32Array(256)
  const ya = Math.max(0, Math.round(g.y0 - BAND_TOP * p))
  const yb = Math.min(img.h, Math.round(g.y0 - BAND_BOTTOM * p))
  // as linhas que passam, de cada lado; o texto da aba ("Purchase") interrompe a faixa no meio
  const rows: Record<'purchase' | 'sell', number[]> = { purchase: [], sell: [] }
  for (let y = ya; y < yb; y++) {
    const l = halfStats(img, y, g.x0 + 0.6 * p, mid - 0.4 * p, hist)
    const r = l && halfStats(img, y, mid + 0.4 * p, g.x0 + g.cols * p - 0.6 * p, hist)
    if (!l || !r || l.uniform < REL_UNIFORM || r.uniform < REL_UNIFORM) continue
    const gray = Math.abs(l.warm) <= REL_GRAY && Math.abs(r.warm) <= REL_GRAY
    if (l.med - r.med >= REL_DIFF && (gray || warmer(l.warm, r.warm))) rows.purchase.push(y)
    else if (r.med - l.med >= REL_DIFF && (gray || warmer(r.warm, l.warm))) rows.sell.push(y)
  }
  const okP = isStrip(rows.purchase, p, minRows(g))
  const okS = isStrip(rows.sell, p, minRows(g))
  if (okP && !okS) return 'purchase'
  if (okS && !okP) return 'sell'
  return null
}

/** A ativa bem mais quente que a outra, e a outra com no máximo metade do calor dela (a inativa é cinza; um
 * cabeçalho quente com um degradê tem as duas metades quentes). */
const warmer = (active: number, other: number) => active - other >= REL_WARMER && other <= 0.5 * active

/** Alguma faixa das linhas (vãos de até REL_GAP célula) com a altura da aba e linhas suficientes. */
function isStrip(ys: number[], p: number, min: number): boolean {
  let start = 0
  for (let i = 1; i <= ys.length; i++) {
    if (i < ys.length && ys[i] - ys[i - 1] <= REL_GAP * p) continue
    const span = ys[i - 1] - ys[start] + 1
    if (i - start >= min && span >= REL_RUN[0] * p && span <= REL_RUN[1] * p) return true
    start = i
  }
  return false
}
