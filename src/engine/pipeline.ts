/** Um quadro da tela vira cursor (todo quadro) e grid do vendedor (no máximo a cada SCAN_INTERVAL_MS). */
import { CursorTracker, type CursorSample } from './vision/cursor'
import { meanGray, type Gray } from './vision/image'
import { scan } from './vision/grid'
import type { GridGeometry, GridScan } from './vision/types'
import { readLabels, type LabelModels } from './vision/label-reader'
import { vendorTab, type Rgba, type VendorTab } from './vision/vendor-tab'
import { revealedBoxes, type RevealedBox } from './vision/revealed'
import { readPrice, type DigitModels, type Rect } from './vision/price-reader'
import { redCells } from './vision/lifted'

export const SCAN_INTERVAL_MS = 350 // o mesmo intervalo de varredura do app desktop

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
}

export type FramePrice = { x: number; y: number; gross: number; charged: number | null }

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
  const near = scan.overlays
    .map((r) => ({ r, d: distance(r, cursor.x, cursor.y) }))
    .filter((o) => o.d <= scan.geometry.pitch)
    .sort((a, b) => a.d - b.d)[0]
  if (!near) return null
  const p = readPrice(gray, near.r, scan.geometry.pitch, digits)
  return p ? { x: cursor.x, y: cursor.y, gross: p.gross, charged: p.charged } : null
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

  constructor(
    private models: LabelModels | null = null,
    private digits: DigitModels | null = null,
  ) {}

  /** `rgba`: o mesmo quadro em cores, para conferir a aba do vendedor (sem ele, todo grid vale, como antes). */
  process(gray: Gray, t: number, hint: GridGeometry | null, rgba?: Rgba): FrameResult {
    let found: GridScan | null | undefined
    let labels: LabelReading[] = []
    let labelMs: number | undefined
    let tab: VendorTab | undefined
    let revealed: RevealedBox[] = []
    if (this.lastScanT === null || t - this.lastScanT >= SCAN_INTERVAL_MS) {
      found = scanVendor(gray, hint)
      this.lastScanT = t
      this.lastGrid = found ? found.geometry : null
      if (found && rgba) tab = vendorTab(rgba, found.geometry)
      if (found && rgba && tab === 'purchase') revealed = revealedBoxes(rgba, found.geometry, found.boxes)
      if (found && this.models) {
        const t0 = performance.now()
        labels = readLabels(gray, found.geometry, found.boxes, this.models)
        labelMs = performance.now() - t0
      }
    }
    const cursor = this.cursor.find(gray, t, this.lastGrid ?? hint)
    let price: FramePrice | null = null
    let priceMs: number | undefined
    if (found && this.digits) {
      const t0 = performance.now()
      price = framePrice(gray, found, tab, cursor, this.digits)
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
    }
  }
}
