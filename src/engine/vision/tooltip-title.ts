/** O nome da categoria no alto do tooltip do vendedor ("Mystery Cargo", "Carga Misteriosa Incomum"): diz de que caixa é
 * o tooltip. O tooltip da caixa de antes acompanha o cursor por um instante quando ele passa para a vizinha, e logo
 * depois de uma compra o estoque já foi reorganizado na tela antes de a página confirmar o novo arranjo: nos dois
 * casos o preço caía na caixa errada. Com o nome lido, o preço só vale na caixa da mesma categoria.
 *
 * A assinatura é a primeira linha de texto do tooltip, recortada nas colunas com texto e reduzida a TITLE_W x TITLE_H
 * (média de área), mais a largura do texto em células: nomes de comprimento diferente se separam pela largura, os de
 * comprimento parecido ("Uncommon Mystery Cargo" e "Uncommon Military Items") pela máscara. Os modelos saem das
 * gravações (`title-models.build.test.ts`): a média das assinaturas de cada categoria. */
import type { Gray } from './image'
import { clip, encode, ncc, type Rect } from './price-reader'

export const TITLE_W = 96
export const TITLE_H = 12
const WIDTH_TOL = 0.25 // células de diferença na largura do texto (~2 letras) para ainda comparar a máscara
const MIN_WIDTH = 0.4 // texto mais estreito que isso (células) não é um nome

// label: o nome da categoria na base (o mesmo em todo idioma); lang: o idioma do texto; mask: TITLE_W x TITLE_H bytes em base64
export type TitleModel = { label: string; lang: string; width: number; mask: string }
export type TitleModels = { minScore: number; margin: number; models: TitleModel[] }
export type TitleSignature = { width: number; mask: Float32Array }

const MIN_LINE = 0.1 // linha de texto mais baixa que isso (fração da célula) é ruído
const BORDER = 3 // px da borda do tooltip (as cantoneiras claras) fora da leitura
const CORNER = 0.25 // células do canto de cima à esquerda do tooltip fora da leitura (o anel do cursor)

/** Onde a seta do mouse pode estar desenhada, a partir do ponto do cursor: o tooltip nasce junto da ponta dela e a
 * seta cobre o começo do nome (gravação 2026-11-14-015044: seta 3 px à esquerda do tooltip, 4 a 19 px abaixo do
 * ponto). Medido em 1080p (célula de 64 px). */
export function arrowArea(x: number, y: number, pitch: number): Rect {
  const k = pitch / 64
  return [x - 3 * k, y - 8 * k, x + 14 * k, y + 22 * k]
}

/** A assinatura do nome no alto do tooltip, ou null sem texto legível. `exclude`: a área da seta do mouse. */
export function titleSignature(gray: Gray, rect: Rect, pitch: number, level: number, exclude?: Rect): TitleSignature | null {
  if (rect[2] >= gray.w - 1) return null // cortado pela beira direita da tela: o nome pode estar cortado
  const [x0, y0, x1, y1] = clip(gray, [rect[0] + BORDER, rect[1] + BORDER, rect[2] - BORDER, rect[3] - BORDER])
  // o anel azul que o jogo desenha junto do cursor fica no canto de cima à esquerda do tooltip (~13 px); o nome começa
  // ~15 px à direita e ~20 px abaixo dele
  const corner = CORNER * pitch
  const lit = (x: number, y: number) =>
    gray.data[y * gray.w + x] >= level &&
    !(x < rect[0] + corner && y < rect[1] + corner) &&
    !(exclude && x >= exclude[0] && x < exclude[2] && y >= exclude[1] && y < exclude[3])
  // a primeira linha de texto: linhas da imagem com pelo menos 2 px acesos, com altura mínima
  let line: { y0: number; y1: number } | null = null
  let start = -1
  for (let y = y0; y <= y1 && !line; y++) {
    let n = 0
    if (y < y1) for (let x = x0; x < x1 && n < 2; x++) if (lit(x, y)) n++
    if (n >= 2 && start < 0) start = y
    if (n < 2 && start >= 0) {
      if (y - start >= MIN_LINE * pitch) line = { y0: start, y1: y }
      start = -1
    }
  }
  if (!line) return null
  let xa = -1
  let xb = -1
  for (let x = x0; x < x1; x++) {
    for (let y = line.y0; y < line.y1; y++) {
      if (lit(x, y)) {
        if (xa < 0) xa = x
        xb = x + 1
        break
      }
    }
  }
  if (xa < 0 || xb - xa < MIN_WIDTH * pitch) return null
  const w = xb - xa
  const h = line.y1 - line.y0
  const mask = new Float32Array(TITLE_W * TITLE_H)
  for (let ty = 0; ty < TITLE_H; ty++) {
    const ya = line.y0 + (ty * h) / TITLE_H
    const yb = line.y0 + ((ty + 1) * h) / TITLE_H
    for (let tx = 0; tx < TITLE_W; tx++) {
      const fa = xa + (tx * w) / TITLE_W
      const fb = xa + ((tx + 1) * w) / TITLE_W
      let sum = 0
      let n = 0
      for (let y = Math.floor(ya); y < Math.ceil(yb); y++) {
        for (let x = Math.floor(fa); x < Math.ceil(fb); x++) {
          n++
          if (lit(x, y)) sum++
        }
      }
      mask[ty * TITLE_W + tx] = n ? sum / n : 0
    }
  }
  return { width: w / pitch, mask }
}

/** Um modelo por categoria e idioma: a média das assinaturas (máscara e largura). */
export function buildTitleModels(samples: { label: string; lang: string; sig: TitleSignature }[], opts: { minScore: number; margin: number }): TitleModels {
  const models: TitleModel[] = []
  for (const key of [...new Set(samples.map((s) => `${s.lang}|${s.label}`))].sort()) {
    const [lang, label] = key.split('|') as [string, string]
    const own = samples.filter((s) => s.label === label && s.lang === lang)
    const bytes = new Uint8Array(TITLE_W * TITLE_H)
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round((own.reduce((a, s) => a + s.sig.mask[i], 0) / own.length) * 255)
    models.push({ label, lang, width: own.reduce((a, s) => a + s.sig.width, 0) / own.length, mask: encode(bytes) })
  }
  return { minScore: opts.minScore, margin: opts.margin, models }
}

const decoded = new WeakMap<TitleModels, { label: string; width: number; t: Float32Array }[]>()

function templates(models: TitleModels): { label: string; width: number; t: Float32Array }[] {
  let out = decoded.get(models)
  if (!out) {
    out = models.models.map(({ label, width, mask }) => {
      const bin = atob(mask)
      const t = new Float32Array(bin.length)
      for (let i = 0; i < bin.length; i++) t[i] = bin.charCodeAt(i) / 255
      return { label, width, t }
    })
    decoded.set(models, out)
  }
  return out
}

/** Nota de cada categoria (a melhor entre os modelos dela): correlação da máscara, 0 com a largura fora da tolerância. */
export function titleScores(sig: TitleSignature, models: TitleModels): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of templates(models)) {
    const s = Math.abs(m.width - sig.width) <= WIDTH_TOL ? ncc(sig.mask, m.t) : 0
    if (s > (out.get(m.label) ?? -Infinity)) out.set(m.label, s)
  }
  return out
}

/** A categoria do nome, ou null se nenhuma passa da nota mínima com folga sobre a segunda. */
export function readTitle(sig: TitleSignature, models: TitleModels): string | null {
  const ranked = [...titleScores(sig, models)].sort((a, b) => b[1] - a[1])
  const [best, second] = ranked
  if (!best || best[1] < models.minScore) return null
  return !second || best[1] - second[1] >= models.margin ? best[0] : null
}
