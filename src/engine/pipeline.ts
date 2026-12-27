/** Um quadro da tela vira cursor (todo quadro) e grid do vendedor (no máximo a cada SCAN_INTERVAL_MS). */
import { CursorTracker, type CursorSample } from './vision/cursor'
import { meanGray, type Gray } from './vision/image'
import { scan, tooltipsNear } from './vision/grid'
import type { GridGeometry, GridScan } from './vision/types'
import { readLabels, type LabelModels } from './vision/label-reader'
import { VENDOR_COLS, vendorTab, type Rgba, type VendorTab } from './vision/vendor-tab'
import { joinOutlined, mergeRevealedPieces, outlinedRevealed, revealedBoxes, type RevealedBox } from './vision/revealed'
import { readPrice, type DigitModels, type Rect } from './vision/price-reader'
import { redCells } from './vision/lifted'
import { arrowArea, readTitle, titleSignature } from './vision/tooltip-title'
import { applyLut, isReference, levelsLut, LevelsTracker, measureLevels } from './vision/levels'

export const SCAN_INTERVAL_MS = 350 // o mesmo intervalo de varredura do app desktop

/** Categorias de carga misteriosa lidas que bastam para ser o vendedor quando a aba não é reconhecida pela cor nem
 * pela regra relativa (filtro de imagem forte), num grid de 9 colunas: o armazém tem 10 e itens com nome de categoria
 * ("Paper" lido 6 vezes no armazém do lobby, gravação 2026-12-25-014140). */
export const LABELS_FOR_VENDOR = 4

export function vendorByLabels(labels: { label: string | null }[], geometry: GridGeometry): boolean {
  if (geometry.cols !== VENDOR_COLS) return false
  let n = 0
  for (const l of labels) if (l.label !== null && ++n >= LABELS_FOR_VENDOR) return true
  return false
}

/** Os rótulos só são lidos onde podem mudar o destino do quadro. O controller recusa a aba Sell e, com a imagem em
 * cores, a tela sem a aba Purchase; sem aba reconhecida, só um grid de 9 colunas ainda vira o vendedor pelas
 * categorias. A leitura no armazém cheio custava ~320 ms por varredura (p95, gravação 2026-12-25-014140). */
export function labelsNeeded(tab: VendorTab | undefined, geometry: GridGeometry): boolean {
  if (tab === 'sell') return false
  return tab !== null || geometry.cols === VENDOR_COLS
}

/** Leitura do rótulo de uma caixa inteira, em células da tela. `label` já normalizado (nome do tipo na base) ou null;
 * `hasText`: havia texto na faixa do rótulo (rótulo ou não). */
export type LabelReading = { col: number; row: number; w: number; h: number; label: string | null; hasText: boolean }

export type FrameResult = {
  t: number
  cursor: CursorSample | null
  scan: GridScan | null | undefined // undefined: sem varredura neste quadro
  mean: number // média de cinza da metade direita (quadro preto)
  labels: LabelReading[] // vazio sem varredura ou sem leitor
  labelMs?: number // tempo da leitura dos rótulos neste quadro (medido no replay)
  /** Aba ativa do vendedor acima do grid achado; undefined sem varredura, sem grid ou sem o quadro em cores. */
  tab?: VendorTab
  /** Caixas que o jogo revelou (fundo da raridade e imagem do item), com a aba Purchase ativa; ausente sem nenhuma. */
  revealed?: RevealedBox[]
  /** Preço do tooltip junto do cursor (aba Purchase); `x, y` é o cursor do quadro, sobre a caixa do tooltip. */
  price?: FramePrice
  priceMs?: number // tempo da procura e leitura do preço neste quadro (medido no replay)
  /** Centros das células vermelhas do grid (caixa levantada), em todo quadro com grid conhecido e cores; ausente sem. */
  red?: [number, number][]
  /** O quadro foi corrigido pela curva dos níveis (filtro de imagem medido); ausente sem curva. */
  leveled?: true
}

/** `title`: a categoria do nome no alto do tooltip (null se não leu); ausente sem modelos de título. */
export type FramePrice = { x: number; y: number; gross: number; charged: number | null; title?: string | null }

/** Distância do ponto ao retângulo (0 dentro dele). */
function distance([x0, y0, x1, y1]: Rect, x: number, y: number): number {
  const dx = Math.max(x0 - x, 0, x - x1)
  const dy = Math.max(y0 - y, 0, y - y1)
  return Math.hypot(dx, dy)
}

/** O preço do tooltip mais perto do cursor, se estiver a até uma célula dele, com a aba Purchase ativa (o Sell
 * também tem tooltip com preço: o de venda). Um tooltip mais longe é de outra caixa, de um quadro antes. */
export function framePrice(gray: Gray, scan: GridScan, tab: VendorTab | undefined, cursor: CursorSample | null, digits: DigitModels | null): FramePrice | null {
  if (tab !== 'purchase' || !cursor || !digits || scan.overlays.length === 0) return null
  // o mais perto até uma célula; no empate, o primeiro
  let near: Rect | undefined
  let nearDistance = Infinity
  for (const r of scan.overlays) {
    const d = distance(r, cursor.x, cursor.y)
    if (d <= scan.geometry.pitch && d < nearDistance) {
      near = r
      nearDistance = d
    }
  }
  if (!near) return null
  const p = readPrice(gray, near, scan.geometry.pitch, digits)
  if (!p) return null
  const out: FramePrice = { x: cursor.x, y: cursor.y, gross: p.gross, charged: p.charged }
  if (digits.titles) {
    const sig = titleSignature(gray, near, scan.geometry.pitch, digits.textLevel, arrowArea(cursor.x, cursor.y, scan.geometry.pitch))
    out.title = sig ? readTitle(sig, digits.titles) : null
  }
  return out
}

/** O vendedor fica na metade direita da tela: sem OCR, é o que separa o grid dele do inventário. */
export function scanVendor(gray: Gray, hint: GridGeometry | null): GridScan | null {
  const half = Math.floor(gray.w / 2)
  return scan(gray, [half, 0, gray.w - half, gray.h], hint)
}

export class FramePipeline {
  private cursor = new CursorTracker()
  private lastScanT: number | null = null
  private lastGrid: GridGeometry | null = null
  private lastScan: GridScan | null = null // a última varredura com grid na aba Purchase (para o preço entre varreduras)
  private levels = new LevelsTracker() // curva dos níveis com filtro de imagem (null sem filtro)
  private raw: Gray | null = null // cópia do quadro original enquanto há curva (reaproveitada)

  constructor(
    private models: LabelModels | null = null,
    private digits: DigitModels | null = null,
  ) {}

  /** Filtro forte antes de haver curva (gravação 2026-12-26-222412, Vibrance da NVIDIA: fundo da caixa 147, borda 218):
   * o fundo claro junta o grid numa caixa só, as categorias não são lidas e a curva, que só vem do vendedor achado,
   * nunca vinha (o vendedor só foi achado 15 s depois, num quadro de sorte). Com os níveis do grid fora da referência,
   * varre de novo o quadro com a curva medida nele; fica com ela se as categorias lidas disserem que é o vendedor.
   * O quadro `gray` passa a ser o corrigido; `raw`, o original (para as medidas dos níveis). */
  private levelFirst(gray: Gray, found: GridScan, labels: LabelReading[], hint: GridGeometry | null) {
    const levels = measureLevels(gray, found.geometry)
    if (!levels || isReference(levels)) return null
    const fixed: Gray = { w: gray.w, h: gray.h, data: gray.data.slice() }
    applyLut(fixed, levelsLut(levels), Math.floor(gray.w / 2))
    const scan = scanVendor(fixed, hint)
    if (!scan) return null
    const read = readLabels(fixed, scan.geometry, scan.boxes, this.models!)
    const n = (xs: LabelReading[]) => xs.filter((x) => x.label !== null).length
    if (!vendorByLabels(read, scan.geometry) || n(read) <= n(labels)) return null
    const raw: Gray = { w: gray.w, h: gray.h, data: gray.data.slice() }
    gray.data.set(fixed.data)
    return { raw, scan, labels: read }
  }

  /** `rgba`: o mesmo quadro em cores, para conferir a aba do vendedor (sem ele, todo grid vale, como antes).
   * Com um filtro de imagem medido, `gray` é corrigido no lugar (metade direita) pela curva dos níveis. */
  process(gray: Gray, t: number, hint: GridGeometry | null, rgba?: Rgba): FrameResult {
    // com a curva: os níveis são medidos na imagem original (uma cópia), a visão usa a corrigida
    let leveled = this.levels.lut !== null
    let raw = gray
    if (this.levels.lut) {
      if (this.raw?.data.length !== gray.data.length) this.raw = { w: gray.w, h: gray.h, data: new Uint8Array(gray.data.length) }
      this.raw.data.set(gray.data)
      raw = this.raw
      applyLut(gray, this.levels.lut, Math.floor(gray.w / 2))
    }
    let found: GridScan | null | undefined
    let labels: LabelReading[] = []
    let labelMs: number | undefined
    let tab: VendorTab | undefined
    let revealed: RevealedBox[] = []
    if (this.lastScanT === null || t - this.lastScanT >= SCAN_INTERVAL_MS) {
      found = scanVendor(gray, hint)
      this.lastScanT = t
      this.lastGrid = found ? found.geometry : null
      this.lastScan = null
      if (found && rgba) tab = vendorTab(rgba, found.geometry)
      if (found && this.models && labelsNeeded(tab, found.geometry)) {
        const t0 = performance.now()
        labels = readLabels(gray, found.geometry, found.boxes, this.models)
        if (tab === null && vendorByLabels(labels, found.geometry)) tab = 'purchase'
        if (rgba && !leveled && (tab === null || tab === 'purchase') && !vendorByLabels(labels, found.geometry)) {
          const boot = this.levelFirst(gray, found, labels, hint)
          if (boot) {
            raw = boot.raw
            found = boot.scan
            labels = boot.labels
            tab = 'purchase'
            leveled = true
          }
        }
        if (rgba && tab === 'purchase') {
          // caixa revelada pelo contorno claro: as divisórias fracas de dentro dela e a imagem do item a partem em
          // pedaços e células incertas; vira a caixa inteira se o rótulo dela for lido (gravação 2026-12-20-190538)
          const outlined = outlinedRevealed(gray, rgba, found.geometry)
          if (outlined.length > 0) {
            const joined = joinOutlined(found, outlined)
            if (joined !== found) {
              const relabeled = readLabels(gray, joined.geometry, joined.boxes, this.models)
              const unread = outlined.filter((o) => !relabeled.some((x) => x.col === o.col && x.row === o.row && x.w === o.w && x.h === o.h && x.label !== null))
              const kept = unread.length === 0 ? joined : joinOutlined(found, outlined.filter((o) => !unread.includes(o)))
              if (kept !== found) labels = kept === joined ? relabeled : readLabels(gray, kept.geometry, kept.boxes, this.models)
              found = kept
            }
          }
          // caixa revelada partida pela imagem do item: os pedaços viram a caixa, com o rótulo relido
          const read = new Map(labels.map((x) => [`${x.col},${x.row},${x.w},${x.h}`, x.label]))
          const boxes = mergeRevealedPieces(rgba, found.geometry, found.boxes, (b) => read.get(`${b.col},${b.row},${b.w},${b.h}`) ?? null)
          if (boxes.length !== found.boxes.length) {
            found = { ...found, boxes }
            labels = readLabels(gray, found.geometry, found.boxes, this.models)
          }
        }
        labelMs = performance.now() - t0
      }
      // só os níveis do vendedor: o armazém e o saque têm outro fundo e outra borda nos itens (gravação 2026-11-07-160851)
      if (found && tab === 'purchase') this.levels.update(measureLevels(raw, found.geometry))
      if (found && tab === 'purchase') this.lastScan = found
      if (found && rgba && tab === 'purchase') revealed = revealedBoxes(rgba, found.geometry, found.boxes)
    }
    const cursor = this.cursor.find(gray, t, this.lastGrid ?? hint)
    let price: FramePrice | null = null
    let priceMs: number | undefined
    if (found && this.digits) {
      const t0 = performance.now()
      price = framePrice(gray, found, tab, cursor, this.digits)
      priceMs = performance.now() - t0
    } else if (found === undefined && this.lastScan && cursor && this.digits) {
      // entre as varreduras: o tooltip só perto do cursor, no grid da última (o tooltip aparece com o cursor parado
      // por um instante e some quando ele sai; a cada 350 ms escapavam muitos)
      const t0 = performance.now()
      const overlays = tooltipsNear(gray, this.lastScan.geometry, cursor.x, cursor.y)
      price = framePrice(gray, { ...this.lastScan, overlays }, 'purchase', cursor, this.digits)
      priceMs = performance.now() - t0
    }
    const grid = this.lastGrid ?? hint
    const red = grid && rgba ? redCells(rgba, grid) : undefined
    // média só da metade direita, a que o worker lê (e onde fica o vendedor)
    return {
      t,
      cursor,
      scan: found,
      mean: meanGray(gray, Math.floor(gray.w / 2)),
      labels,
      ...(labelMs !== undefined && { labelMs }),
      ...(tab !== undefined && { tab }),
      ...(revealed.length > 0 && { revealed }),
      ...(price && { price }),
      ...(priceMs !== undefined && { priceMs }),
      ...(red && { red }),
      ...(leveled && { leveled: true as const }),
    }
  }
}
