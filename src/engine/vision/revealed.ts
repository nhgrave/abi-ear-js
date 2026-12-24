/** Caixas reveladas: quando o jogo revela o conteúdo de caixas do vendedor ("Reveladas para você: 4 cargas
 * misteriosas de qualidade Roxa"), a caixa ganha o fundo da cor da raridade e a imagem do item, desenhada com 80% do
 * tamanho da caixa e centralizada (medido na gravação 2026-11-07-160851). A imagem é comparada com os ícones dos itens
 * possíveis: o que bate com folga é o item da caixa. */
import { cellKey, cellOrigin, type BoxRect, type GridGeometry, type GridScan } from './types'
import type { Gray } from './image'
import type { Rgba } from './vendor-tab'

export const SIG_CELL = 48 // px por célula na comparação (a 32 a folga entre o item certo e o segundo cai um pouco)
export const ICON_FILL = 0.8 // fração da caixa que a imagem do item ocupa (no lado que limita)
export const REVEALED_TINT = 8 // fundo com canais diferentes por isso: colorido pela raridade (o comum é cinza ~15,17,17)
export const MIN_SCORE = 0.6 // item certo ~0,74–0,92; o melhor ícone numa caixa comum fica abaixo de 0,5
export const MIN_MARGIN = 0.15 // folga sobre o segundo ícone (na gravação, o segundo ficou abaixo de 0,45)
// ou nota menor com folga grande: o Hydraulic Expander (2026-12-20-190538) bate 0,44–0,48 contra 0,21 do segundo (o
// ícone da base é outra imagem); nas reveladas sem item à mostra (só a qualidade) o melhor fica em até 0,28, com folga
// de no máximo 0,07
export const MIN_SCORE_WIDE = 0.4
export const MIN_MARGIN_WIDE = 0.2

/** Se a melhor nota, com essa segunda, identifica o item. */
export function accepts(best: number, second: number): boolean {
  const margin = best - second
  return (best >= MIN_SCORE && margin >= MIN_MARGIN) || (best >= MIN_SCORE_WIDE && margin >= MIN_MARGIN_WIDE)
}

/** Imagem RGBA (ícone do item ou caixa reamostrada). */
export type IconSource = { w: number; h: number; data: Uint8ClampedArray | Uint8Array }
/** Caixa ou ícone na escala da comparação: (w células x SIG_CELL) por (h células x SIG_CELL), RGBA. */
export type BoxImage = { w: number; h: number; rgba: Uint8ClampedArray }

const at = (img: Rgba, x: number, y: number) => (y * img.w + x - (img.x0 ?? 0)) * 4

/** Cor média do fundo nos dois cantos de baixo da caixa (longe da imagem do item, que fica no centro), ou null se
 * os cantos caem fora do quadro. */
export function backgroundColor(img: Rgba, geom: GridGeometry, box: BoxRect): [number, number, number] | null {
  const [ox, oy] = cellOrigin(geom, box.col, box.row)
  const bw = Math.round(box.w * geom.pitch)
  const bh = Math.round(box.h * geom.pitch)
  const x0 = img.x0 ?? 0
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (const left of [3, bw - 9]) {
    for (let y = bh - 8; y < bh - 3; y++) {
      const sy = Math.round(oy) + y
      if (sy < 0 || sy >= img.h) continue
      for (let x = left; x < left + 6; x++) {
        const sx = Math.round(ox) + x
        if (sx < x0 || sx >= x0 + img.w) continue
        const i = at(img, sx, sy)
        r += img.data[i]
        g += img.data[i + 1]
        b += img.data[i + 2]
        n++
      }
    }
  }
  return n === 0 ? null : [r / n, g / n, b / n]
}

/** A raridade (como `rarity` na base) pela cor do fundo da caixa revelada, ou null se a cor não é uma das medidas.
 * Medido nas gravações (cantos de baixo): dourado ~(44,30,8) nos itens de raridade 5 (Car Battery, Mutant Heart
 * Sample...), roxo ~(28,21,41) nos de raridade 4 (Portable Jack, Space Boy Comic). Um tooltip ou o cursor por cima
 * clareia o canto e sai acinzentado, ~(57,48,35), com (r - b) / r ~0,4 contra 0,5–0,9 no dourado: fica de fora. Azul e vermelho ainda sem medida. */
export function rarityOf([r, g, b]: readonly [number, number, number]): number | null {
  if (r >= g + 8 && g >= b + 8 && (r - b) / r >= 0.45) return 5 // acinzentado: (r - b) / r ~0,3–0,4
  if (b >= r + 5 && r >= g + 4) return 4
  return null
}

/** Diferença entre o maior e o menor canal da cor média do fundo: colorido pela raridade quando revelada. */
export function backgroundTint(img: Rgba, geom: GridGeometry, box: BoxRect): number {
  const c = backgroundColor(img, geom, box)
  return c ? Math.max(...c) - Math.min(...c) : 0
}

/** Média de área de um retângulo da fonte em cada pixel do destino; o que cai fora da fonte conta como transparente. */
function resample(src: IconSource, sx: number, sy: number, sw: number, sh: number, tw: number, th: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(tw * th * 4)
  for (let y = 0; y < th; y++) {
    const ya = sy + (y * sh) / th
    const yb = sy + ((y + 1) * sh) / th
    for (let x = 0; x < tw; x++) {
      const xa = sx + (x * sw) / tw
      const xb = sx + ((x + 1) * sw) / tw
      const acc = [0, 0, 0, 0]
      let n = 0
      for (let yy = Math.floor(ya); yy < Math.ceil(yb); yy++) {
        for (let xx = Math.floor(xa); xx < Math.ceil(xb); xx++) {
          n++
          if (xx < 0 || yy < 0 || xx >= src.w || yy >= src.h) continue
          const i = (yy * src.w + xx) * 4
          for (let c = 0; c < 4; c++) acc[c] += src.data[i + c]
        }
      }
      const o = (y * tw + x) * 4
      for (let c = 0; c < 4; c++) out[o + c] = n ? acc[c] / n : 0
    }
  }
  return out
}

/** A caixa da tela na escala da comparação. */
export function boxImage(img: Rgba, geom: GridGeometry, box: BoxRect): BoxImage {
  const [ox, oy] = cellOrigin(geom, box.col, box.row)
  const x0 = img.x0 ?? 0
  const w = box.w * SIG_CELL
  const h = box.h * SIG_CELL
  // coordenadas da tela; a fonte começa em x0 (o worker lê só a metade direita)
  const rgba = resample(img, ox - x0, oy, box.w * geom.pitch, box.h * geom.pitch, w, h)
  return { w, h, rgba }
}

/** O ícone do item como o jogo o desenha numa caixa de w x h células: 80% da caixa no lado que limita, centralizado,
 * com o fundo transparente. */
export function iconImage(icon: IconSource, cellsW: number, cellsH: number): BoxImage {
  const w = cellsW * SIG_CELL
  const h = cellsH * SIG_CELL
  const k = Math.min((ICON_FILL * w) / icon.w, (ICON_FILL * h) / icon.h)
  const ix = (w - icon.w * k) / 2
  const iy = (h - icon.h * k) / 2
  const rgba = resample(icon, -ix / k, -iy / k, w / k, h / k, w, h)
  return { w, h, rgba }
}

/** Correlação normalizada entre a caixa e o ícone, nos três canais, só nos pixels do ícone (alfa de pelo menos metade). */
export function iconScore(box: BoxImage, icon: BoxImage): number {
  let n = 0
  let sm = 0
  let st = 0
  let smm = 0
  let stt = 0
  let smt = 0
  for (let i = 0; i < icon.rgba.length; i += 4) {
    if (icon.rgba[i + 3] < 128) continue
    for (let c = 0; c < 3; c++) {
      const m = box.rgba[i + c]
      const v = icon.rgba[i + c]
      sm += m
      st += v
      smm += m * m
      stt += v * v
      smt += m * v
      n++
    }
  }
  if (n === 0) return 0
  const vm = smm - (sm * sm) / n
  const vt = stt - (st * st) / n
  return vm > 0 && vt > 0 ? (smt - (sm * st) / n) / Math.sqrt(vm * vt) : 0
}

/** O item da caixa revelada entre os candidatos, ou null se nenhum bate o bastante ou dois batem parecido. */
export function identify(
  box: BoxImage,
  icons: { itemId: number; image: BoxImage }[],
  rivals?: () => BoxImage[] | null,
): { itemId: number; score: number } | null {
  let best = { itemId: -1, score: -Infinity }
  let second = 0
  for (const { itemId, image } of icons) {
    const score = iconScore(box, image)
    if (score > best.score) {
      second = Math.max(second, best.score)
      best = { itemId, score }
    } else if (score > second) second = score
  }
  if (!accepts(best.score, second)) return null
  if (best.score >= MIN_SCORE && best.score - second >= MIN_MARGIN) return best
  // pela nota menor: a folga vale também contra `rivals` (os outros itens do tamanho, fora da categoria e da raridade).
  // Com um só candidato o segundo seria 0 e qualquer nota acima de 0,4 passaria (o item certo pode não estar entre
  // eles: categoria lida errada, base mais velha que o jogo). null de `rivals`: ícones ainda carregando
  if (!rivals) return best
  const others = rivals()
  if (others === null) return null
  for (const image of others) second = Math.max(second, iconScore(box, image))
  return best.score - second >= MIN_MARGIN_WIDE ? best : null
}

export const MAX_ITEM_CELLS = 3 // maior largura e altura de item na base

/** Junta os pedaços de uma caixa revelada que o quadro leu partida: a imagem do item pode criar divisórias falsas
 * (gravação 2026-11-29-190317: o cilindro do Mutant Heart Sample partiu a 2x3 em 2x1 + 1x1 + 1x1 + 2x1). Uma caixa
 * acesa no fundo colorido, com categoria lida, absorve os pedaços abaixo e à direita dela quando eles formam com ela um retângulo exato, de
 * fundo colorido nos cantos de baixo, e cada pedaço está sem categoria e aceso ou colorido (uma caixa vizinha comum é
 * cinza e não acende). Fica o maior retângulo. `labelOf`: a categoria lida em cada caixa do quadro. */
export function mergeRevealedPieces(img: Rgba, geom: GridGeometry, boxes: readonly BoxRect[], labelOf: (b: BoxRect) => string | null): BoxRect[] {
  const tinted = (b: BoxRect) => backgroundTint(img, geom, b) >= REVEALED_TINT
  const within = (b: BoxRect, r: BoxRect) => b.col >= r.col && b.row >= r.row && b.col + b.w <= r.col + r.w && b.row + b.h <= r.row + r.h
  const touches = (b: BoxRect, r: BoxRect) => b.col < r.col + r.w && r.col < b.col + b.w && b.row < r.row + r.h && r.row < b.row + b.h
  let out = [...boxes]
  for (const top of [...boxes].sort((a, b) => a.row - b.row || a.col - b.col)) {
    // o rótulo só existe na caixa de verdade: sem categoria lida, o de cima é um pedaço (a caixa cortada pelo alto)
    if (!out.includes(top) || !top.lit || top.clipped || labelOf(top) === null || !tinted(top)) continue
    let best: { rect: BoxRect; pieces: BoxRect[] } | null = null
    for (let w = top.w; w <= MAX_ITEM_CELLS; w++) {
      for (let h = top.h; h <= MAX_ITEM_CELLS; h++) {
        const rect: BoxRect = { col: top.col, row: top.row, w, h, clipped: false, lit: true }
        if ((w === top.w && h === top.h) || rect.col + w > geom.cols || rect.row + h > geom.rows) continue
        if (best && w * h <= best.rect.w * best.rect.h) continue
        const hit = out.filter((b) => touches(b, rect))
        if (!hit.every((b) => within(b, rect) && !b.clipped)) continue
        if (hit.reduce((n, b) => n + b.w * b.h, 0) !== w * h) continue // célula incerta ou vazia dentro
        const pieces = hit.filter((b) => b !== top)
        if (!pieces.every((b) => labelOf(b) === null && (b.lit || tinted(b)))) continue
        if (!tinted(rect)) continue
        best = { rect, pieces }
      }
    }
    if (best) out = [...out.filter((b) => b !== top && !best!.pieces.includes(b)), best.rect]
  }
  return out.sort((a, b) => a.row - b.row || a.col - b.col)
}

/** Caixa revelada achada num quadro, em células da tela, com a imagem dela para comparar com os ícones. */
/** `color`: a cor média do fundo (a da raridade). */
export type RevealedBox = { col: number; row: number; w: number; h: number; image: BoxImage; color: [number, number, number] }

/** As caixas inteiras com imagem abaixo do rótulo (lit) e fundo colorido: as que o jogo revelou. */
export function revealedBoxes(img: Rgba, geom: GridGeometry, boxes: readonly BoxRect[]): RevealedBox[] {
  const out: RevealedBox[] = []
  for (const b of boxes) {
    if (!b.lit || b.clipped) continue
    const color = backgroundColor(img, geom, b)
    if (!color || Math.max(...color) - Math.min(...color) < REVEALED_TINT) continue
    out.push({ col: b.col, row: b.row, w: b.w, h: b.h, image: boxImage(img, geom, b), color })
  }
  return out
}

// O contorno da caixa revelada (gravação 2026-12-20-190538): linha fina de cinza ~125 com ~30–50 dos dois lados. As
// divisórias de dentro dela e as entre caixas comuns ficam em ~60 (contraste ~30), e a imagem do item, larga, não tem
// contraste de linha. Medido lá: 1,0 nos lados das duas reveladas, no máximo 0,3 em qualquer outra divisória.
export const OUTLINE_LEVEL = 95 // pico mínimo da linha
export const OUTLINE_CONTRAST = 40 // pico menos o mais claro dos dois lados, a 3 px dele
export const OUTLINE_FILL = 0.8 // fração do lado (fora das pontas) em que a linha aparece

/** Fração de um lado de célula com a linha clara do contorno: `vertical` em x = at, de `from` a `to` em y (ou o
 * contrário). As pontas (10% de cada lado) ficam de fora: lá a linha cruza a outra divisória. */
function outlineFill(gray: Gray, vertical: boolean, at: number, from: number, to: number, pitch: number): number {
  const G = (u: number, v: number) => {
    const [x, y] = vertical ? [u, v] : [v, u]
    return x < 0 || y < 0 || x >= gray.w || y >= gray.h ? 0 : gray.data[y * gray.w + x]
  }
  const a = Math.round(at)
  let ok = 0
  let n = 0
  for (let s = Math.ceil(from + 0.1 * pitch); s < to - 0.1 * pitch; s++) {
    let best = -1
    let d0 = 0
    for (let d = -2; d <= 2; d++) {
      const v = G(a + d, s)
      if (v > best) [best, d0] = [v, d]
    }
    n++
    if (best >= OUTLINE_LEVEL && best - Math.max(G(a + d0 - 3, s), G(a + d0 + 3, s)) >= OUTLINE_CONTRAST) ok++
  }
  return n ? ok / n : 0
}

/** As caixas reveladas inteiras achadas pelo contorno claro: começam numa célula com o contorno à esquerda e em cima,
 * vão até o primeiro contorno à direita e embaixo, e só valem com o contorno nos quatro lados inteiros e o fundo
 * colorido. As divisórias fracas de dentro (que a imagem do item apaga em parte) não contam. */
export function outlinedRevealed(gray: Gray, img: Rgba, geom: GridGeometry): BoxRect[] {
  const { x0, y0, pitch: p, cols, rows } = geom
  const memo = new Map<string, boolean>()
  const lit = (vertical: boolean, line: number, cell: number) => {
    const k = `${vertical ? 'v' : 'h'}${line},${cell}`
    let v = memo.get(k)
    if (v === undefined) {
      v = vertical
        ? outlineFill(gray, true, x0 + line * p, y0 + cell * p, y0 + (cell + 1) * p, p) >= OUTLINE_FILL
        : outlineFill(gray, false, y0 + line * p, x0 + cell * p, x0 + (cell + 1) * p, p) >= OUTLINE_FILL
      memo.set(k, v)
    }
    return v
  }
  const out: BoxRect[] = []
  const inside = (c: number, r: number) => out.some((b) => c >= b.col && r >= b.row && c < b.col + b.w && r < b.row + b.h)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (inside(c, r) || !lit(true, c, r) || !lit(false, r, c)) continue
      let w = 0
      for (let k = 1; k <= MAX_ITEM_CELLS && c + k <= cols && lit(false, r, c + k - 1); k++) if (lit(true, c + k, r)) { w = k; break }
      let h = 0
      for (let k = 1; k <= MAX_ITEM_CELLS && r + k <= rows && lit(true, c, r + k - 1); k++) if (lit(false, r + k, c)) { h = k; break }
      if (!w || !h) continue
      let closed = true
      for (let i = 0; i < w && closed; i++) closed = lit(false, r, c + i) && lit(false, r + h, c + i)
      for (let j = 0; j < h && closed; j++) closed = lit(true, c, r + j) && lit(true, c + w, r + j)
      const rect: BoxRect = { col: c, row: r, w, h, clipped: false, lit: true }
      if (closed && backgroundTint(img, geom, rect) >= REVEALED_TINT) out.push(rect)
    }
  }
  return out
}

/** O quadro com cada caixa revelada achada pelo contorno no lugar dos pedaços e células incertas dentro dela. Uma
 * caixa lida que atravessa o contorno desfaz aquela troca (a leitura não fecha com uma caixa revelada), e um tooltip
 * por cima também (a imagem da caixa estaria coberta). */
export function joinOutlined(scan: GridScan, rects: readonly BoxRect[]): GridScan {
  let boxes = [...scan.boxes]
  const uncertain = new Set(scan.uncertain)
  let changed = false
  for (const rect of rects) {
    const within = (b: BoxRect) => b.col >= rect.col && b.row >= rect.row && b.col + b.w <= rect.col + rect.w && b.row + b.h <= rect.row + rect.h
    const touches = (b: BoxRect) => b.col < rect.col + rect.w && rect.col < b.col + b.w && b.row < rect.row + rect.h && rect.row < b.row + b.h
    const [ox, oy] = cellOrigin(scan.geometry, rect.col, rect.row)
    const [ex, ey] = [ox + rect.w * scan.geometry.pitch, oy + rect.h * scan.geometry.pitch]
    if (scan.overlays.some(([xa, ya, xb, yb]) => xa < ex && ox < xb && ya < ey && oy < yb)) continue // tooltip por cima
    const hit = boxes.filter(touches)
    if (!hit.every(within)) continue
    boxes = [...boxes.filter((b) => !hit.includes(b)), { ...rect, clipped: false, lit: true }]
    for (let c = rect.col; c < rect.col + rect.w; c++) for (let r = rect.row; r < rect.row + rect.h; r++) uncertain.delete(cellKey(c, r))
    changed = true
  }
  if (!changed) return scan
  boxes.sort((a, b) => a.row - b.row || a.col - b.col)
  return { ...scan, boxes, uncertain }
}
