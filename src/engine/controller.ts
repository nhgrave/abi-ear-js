/** Junta visão, cursor, rótulos e áudio na sessão do vendedor (abi_ear/controller.py sem tooltip nem calibração). */
import { attribute, CursorHistory, type Attribution } from './attribution'
import type { ListenEvent } from './audio/listener'
import { rank, type Candidate } from './candidates'
import type { Dataset } from './data/dataset'
import type { FramePrice, FrameResult, LabelReading } from './pipeline'
import { allProfileIds, profilesForLabels, type ProfileChoice } from './profiles'
import { TrackedBox, VendorSession } from './session'
import type { CandidateView, SessionView } from './view'
import { boxCells, cellKey, type GridGeometry, type GridScan } from './vision/types'
import { identify, rarityOf, type BoxImage, type RevealedBox } from './vision/revealed'
import { MIN_ARROW_SCORE } from './vision/arrow'

/** Ícone de um item na escala da comparação de caixas reveladas (w x h células), ou null enquanto não carregou. */
export type IconLookup = (itemId: number, w: number, h: number) => BoxImage | null

export const MAX_LAYOUT_AGE_MS = 1500 // pegada só vale se o grid foi visto há pouco
export const OTHER_PITCH = 0.1 // célula deste tanto maior/menor que a do vendedor guardado: outra tela (inventário)
export const MIN_TEXTS_TO_REJECT = 3 // outro grid do jogo: tantas caixas com texto e nenhum é rótulo de caixa
const PRICE_EDGE = 0.06 // fração da célula: a ponta da seta mais perto que isso de outra caixa não grava preço
const PRICE_REST_MS = 250 // cursor parado na caixa por esse tempo antes de valer o preço do tooltip
const HELD_PRICES = 4 // preços lidos entre duas varreduras guardados até a próxima (só os últimos)
const VOTES_TO_ACCEPT = 2 // leituras iguais, em quadros diferentes, para a categoria valer
// Pegada confirmada pela caixa levantada: com chiado ou chuva no áudio (gravações 2026-11-13-202426 e 213119), sons de
// pegar reais ficavam em 0,50–0,69; a caixa sob o cursor fica vermelha de 0 a 290 ms antes do instante do som. Só
// com chuva, nenhum trecho sem pegada passou de 0,45 na 213119.
export const LIFT_MIN_SCORE = 0.5
export const LIFT_WINDOW_MS: [before: number, after: number] = [400, 200] // vermelho na caixa entre t − 400 e t + 200
export const LIFT_CLEAR_MS = 1200 // e algum quadro sem vermelho nela entre t − 1200 e t − 400 (não é fundo vermelho)
export const LIFT_DECIDE_MS = 1000 // decide depois disso: a pegada do mesmo som (emitida ~0,7 s depois) já chegou
export const LIFT_SAME_SOUND_MS = 400 // near-miss tão perto de uma pegada é o mesmo som
const LIFT_KEEP_MS = 3000

type Pickup = Extract<ListenEvent, { kind: 'pickup' }>
type NearMiss = Extract<ListenEvent, { kind: 'near-miss' }>
export type PickupOutcome =
  | { kind: 'assigned'; uid: number; event: Pickup }
  | { kind: 'unassigned'; reason: Extract<Attribution, { kind: 'none' }>['reason'] | 'no-vendor' | 'wrong-size'; event: Pickup }

const NO_LABELS: ReadonlyMap<string, string | null> = new Map()

/** Preço gravado numa caixa num quadro: a caixa (em linhas de conteúdo) e o preço lido. */
export type PriceAssigned = { box: { col: number; row: number; w: number; h: number; label: string | null }; gross: number; charged: number | null }

const candidateView = (c: Candidate): CandidateView => ({
  itemId: c.item.id,
  name: c.item.name,
  pct: c.pct,
  rarity: c.item.rarity,
  icon: c.item.iconUrl ? `data/icons/${Math.trunc(c.item.id)}.png` : null,
})

export class Controller {
  session = new VendorSession()
  /** Sessões trocadas desde a criação (Limpar, outro vendedor, estoque muito mudado): o registro marca cada troca. */
  sessions = 0
  profileChoice: ProfileChoice = 'auto'
  vendorVisible = false
  /** Algum rótulo já foi confirmado desde que a página abriu: o jogo está num idioma que a página lê. Só então valem
   * as regras que dependem de rótulo (outra tela pelo texto, dica de busca); antes, tudo como na v0.1. */
  labelsSeen = false
  lastArrowMs: number | null = null
  /** Ícones dos itens para identificar as caixas reveladas (a página e o replay os fornecem). */
  icons: IconLookup | null = null
  private history = new CursorHistory()
  private votes = new Map<number, { label: string; n: number }>() // uid da caixa -> leitura e quantas vezes seguidas
  private reds: { t: number; points: [number, number][] }[] = [] // células vermelhas dos últimos quadros
  private misses: NearMiss[] = [] // near-misses esperando a confirmação pela caixa levantada
  private heldPrices: { p: FramePrice; t: number }[] = [] // lidos desde a última varredura, à espera da próxima
  private pickupTimes: number[] = []
  private sizes: [number, number][]

  constructor(public ds: Dataset) {
    const seen = new Set<string>()
    this.sizes = []
    for (const [w, h] of [...ds.items.values()].map((it) => it.size)) {
      if (!seen.has(`${w}x${h}`)) seen.add(`${w}x${h}`) && this.sizes.push([w, h])
    }
  }

  /** Algum item cabe: inteira, com o tamanho exato (o vendedor não gira itens); cortada na borda de cima ou de baixo, com a
   * mesma largura e altura de pelo menos a parte visível. */
  private possible(b: { w: number; h: number; clipped: boolean }): boolean {
    return this.sizes.some(([w, h]) => w === b.w && (b.clipped ? h >= b.h : h === b.h))
  }

  profiles(): number[] {
    const c = this.profileChoice
    if (c === 'all') return allProfileIds(this.ds)
    if (c === 'auto') return profilesForLabels(this.ds, this.seenLabels())
    return [c]
  }

  setProfile(choice: ProfileChoice): void {
    this.profileChoice = choice
    this.rerankPicked()
  }

  clear(): void {
    this.newSession()
  }

  /** Grid do vendedor para a visão procurar primeiro. Depois que a página leu rótulos, só com algum rótulo lido nele
   * (um grid de inventário guardado por engano não pode prender a busca). */
  hint(): GridGeometry | null {
    const boxes = [...this.session.boxes.values()]
    if (boxes.length === 0) return null
    if (this.labelsSeen && !boxes.some((b) => b.label !== null)) return null
    return this.session.geometry
  }

  /** Um quadro analisado. Devolve os preços gravados em caixas neste quadro (para os eventos da gravação): na varredura,
   * também os lidos nos quadros desde a anterior. */
  onFrame(r: FrameResult): PriceAssigned[] {
    if (r.red) {
      this.reds.push({ t: r.t, points: r.red })
      while (this.reds.length && r.t - this.reds[0]!.t > LIFT_KEEP_MS) this.reds.shift()
    }
    if (r.cursor) {
      this.history.add(r.cursor)
      this.lastArrowMs = r.t
    } else {
      this.history.add({ t: r.t, missing: true })
    }
    // sem varredura neste quadro: o preço do tooltip (procurado em todo quadro) espera a próxima varredura, que diz se
    // o arranjo da tela ainda é o guardado (uma rolagem ou uma compra no meio tempo mudaria a caixa sob o cursor)
    if (r.scan === undefined) {
      if (r.price && this.vendorVisible) {
        this.heldPrices.push({ p: r.price, t: r.t })
        if (this.heldPrices.length > HELD_PRICES) this.heldPrices.shift()
      }
      return []
    }
    const held = this.heldPrices
    this.heldPrices = []
    // só o vendedor tem a aba Purchase ativa acima do grid: armazém, saque, chão e a aba Sell não são o vendedor
    if (r.scan !== null && r.tab !== undefined && r.tab !== 'purchase') {
      this.vendorVisible = false // a sessão fica guardada
      return []
    }
    const readings = r.labels
    const anyLabel = readings.some((x) => x.label !== null)
    if (r.scan === null || this.rejectedByText(r.scan, readings, anyLabel) || this.otherScreen(r.scan, readings, anyLabel, r.t)) {
      this.vendorVisible = false // a sessão fica guardada: o vendedor pode ser reaberto
      return []
    }
    if (this.session.isExpired(r.t) && this.session.boxes.size > 0 && !this.session.reopen(r.scan)) {
      this.newSession() // outro vendedor, ou o estoque mudou demais
    }
    this.vendorVisible = true
    // só vota quando a sessão aplicou o scan: aguardando confirmação, as posições guardadas são as do layout anterior
    // os rótulos do quadro só ajudam a reconhecer as caixas numa reorganização; a categoria vem da votação
    const hints = new Map(readings.flatMap((x) => (x.label !== null ? [[cellKey(x.col, x.row), x.label] as const] : [])))
    const changedBefore = this.session.layoutChangedAt
    if (!this.session.applyScan(this.plausible(r.scan), NO_LABELS, r.t, hints)) return []
    this.vote(readings, r.t)
    if (r.revealed) this.reveal(r.revealed)
    // os preços lidos desde a varredura anterior valem se esta não viu o arranjo mudar
    const reads = [...(this.session.layoutChangedAt === changedBefore ? held : []), ...(r.price ? [{ p: r.price, t: r.t }] : [])]
    // os quadros desde a varredura anterior costumam ler o mesmo tooltip: um evento por caixa, com o preço que ficou nela
    const byBox = new Map<string, PriceAssigned>()
    let titled = false
    for (const h of reads) if (this.voteTitle(h.p, h.t)) titled = true
    if (titled) this.rerankPicked()
    for (const h of reads) {
      const a = this.setPrice(h.p, h.t)
      if (!a) continue
      const key = cellKey(a.box.col, a.box.row)
      byBox.delete(key)
      byBox.set(key, a)
    }
    return [...byBox.values()]
  }

  /** Grava o preço do tooltip na caixa inteira sob o cursor do quadro; leitura nova substitui a anterior. */
  private setPrice(p: FramePrice, t: number): PriceAssigned | null {
    const box = this.session.boxAtScreen(p.x, p.y)
    // um número que não é preço de nenhuma pool é leitura errada: não apaga o preço bom que a caixa já tem
    if (!this.ds.poolPrices.has(p.gross)) return null
    // a tela mostra um arranjo que a sessão ainda não aceitou (o estoque se reorganizou depois de uma compra): a caixa
    // guardada naquele lugar não é a da tela
    if (!this.session.settled) return null
    if (!box || box.clipped || this.nearOtherBox(box, p.x, p.y)) return null
    // o nome no alto do tooltip diz de que caixa ele é: outro nome é o tooltip de outra caixa; o mesmo nome encurta a
    // espera do cursor parado (ver cursorRestedOn). Caixa ainda sem categoria ou nome não lido: a espera inteira
    const titled = p.title != null && box.label !== null
    if (titled && p.title !== box.label) return null
    if (!this.cursorRestedOn(box, t, titled)) return null
    box.price = { gross: p.gross, charged: p.charged }
    // só a lista com preço: a sem preço (o grid com o switch desligado) não muda por passar o mouse; antes de pegar a
    // caixa mostra só a categoria
    if (box.picks > 0 || box.revealedItem !== null) this.rerankPriced(box)
    return { box: { col: box.col, row: box.row, w: box.w, h: box.h, label: box.label }, gross: p.gross, charged: p.charged }
  }

  /** A ponta da seta a poucos px de outra caixa (ou de célula vazia): o jogo pode estar mostrando o tooltip dela. */
  private nearOtherBox(box: TrackedBox, x: number, y: number): boolean {
    const m = PRICE_EDGE * (this.session.geometry?.pitch ?? 64)
    return [[x - m, y], [x + m, y], [x, y - m], [x, y + m]].some(([px, py]) => this.session.boxAtScreen(px, py)?.uid !== box.uid)
  }

  /** A seta esteve sobre a caixa em todos os quadros dos últimos PRICE_REST_MS: o tooltip da caixa de antes acompanha
   * o cursor por um instante quando ele passa para a vizinha (nas gravações, preços de outra categoria caíam nela). */
  private cursorRestedOn(box: TrackedBox, t: number, titled = false): boolean {
    if (t - this.session.layoutChangedAt < PRICE_REST_MS) return false // rolou ou reorganizou sob o cursor parado
    const all = this.history.between(t - PRICE_REST_MS, t)
    const onBox = (s: (typeof all)[number]) => !('missing' in s) && s.score >= MIN_ARROW_SCORE && this.session.boxAtScreen(s.x, s.y)?.uid === box.uid
    // com o nome do tooltip igual à categoria da caixa, bastam este quadro e o anterior nela (com quadros a até 250 ms),
    // desde que o cursor não tenha vindo de outra caixa da mesma categoria nesse tempo (o nome não separa as duas): aí,
    // a espera inteira
    let samples = all
    if (titled) {
      const twin = all.some((s) => {
        if ('missing' in s) return false
        const b = this.session.boxAtScreen(s.x, s.y)
        return b != null && b.uid !== box.uid && b.label === box.label
      })
      if (!twin) samples = all.slice(-2)
    }
    if (samples.length < 2) return false
    return samples.every(onBox)
  }

  /** O preço da caixa vale se alguma pool da categoria (qualquer uma, sem categoria lida) tem esse preço nos perfis
   * em uso; um preço sem pool (o cobrado com desconto, ou lido errado) é como nenhum. */
  private validPrice(box: TrackedBox): number | null {
    if (!box.price) return null
    const typeId = box.label !== null ? (this.ds.typeIds.get(box.label) ?? null) : null
    return this.ds.hasPoolAt(this.profiles(), typeId, box.price.gross) ? box.price.gross : null
  }

  /** Identifica as caixas reveladas ainda sem item: a imagem dentro delas contra os ícones dos itens que cabem. */
  private reveal(found: readonly RevealedBox[]): void {
    if (!this.icons) return
    for (const rb of found) {
      const box = [...this.session.boxes.values()].find(
        (b) => !b.clipped && b.col === rb.col && b.row === rb.row + this.session.rowOffset && b.w === rb.w && b.h === rb.h,
      )
      if (!box || box.revealedItem !== null) continue
      const icons: { itemId: number; image: BoxImage }[] = []
      let pending = false
      // só os itens da raridade da cor do fundo, se ela for conhecida e sobrar algum
      const fits = this.revealCandidates(box)
      const rarity = rarityOf(rb.color)
      const ofRarity = rarity === null ? [] : fits.filter((id) => this.ds.items.get(id)?.rarity === rarity)
      for (const id of ofRarity.length > 0 ? ofRarity : fits) {
        const image = this.icons(id, rb.w, rb.h)
        if (image) icons.push({ itemId: id, image })
        else pending = true // ícone ainda carregando: tenta no próximo quadro
      }
      if (pending) continue
      const rivals = () => {
        const out: BoxImage[] = []
        for (const [id, it] of this.ds.items) {
          if (it.size[0] !== rb.w || it.size[1] !== rb.h || icons.some((x) => x.itemId === id)) continue
          const image = this.icons!(id, rb.w, rb.h)
          if (image === null) return null
          out.push(image)
        }
        return out
      }
      const hit = identify(rb.image, icons, rivals)
      if (!hit) continue
      box.revealedItem = hit.itemId
      this.rerank(box)
    }
  }

  /** Itens do tamanho da caixa nos pools dos perfis em uso (da categoria, se lida); sem nenhum, todos desse tamanho. */
  private revealCandidates(box: TrackedBox): number[] {
    const typeId = box.label !== null ? (this.ds.typeIds.get(box.label) ?? null) : null
    const fits = (id: number) => {
      const it = this.ds.items.get(id)
      return !!it && it.size[0] === box.w && it.size[1] === box.h
    }
    const inPools = (type: number | null) => {
      const ids = new Set<number>()
      for (const p of this.profiles()) for (const pool of this.ds.poolsFor(p, type, null)) for (const e of pool.entries) if (fits(e.itemId)) ids.add(e.itemId)
      return [...ids]
    }
    const byType = typeId !== null ? inPools(typeId) : []
    if (byType.length) return byType
    const any = inPools(null)
    return any.length ? any : [...this.ds.items.keys()].filter(fits)
  }

  /** Som de pegar abaixo do limite: vira pegada se a caixa sob o cursor ficar vermelha (`confirmLifted`). */
  onNearMiss(e: NearMiss): void {
    if (e.score >= LIFT_MIN_SCORE) this.misses.push(e)
  }

  /** Decide os near-misses com LIFT_DECIDE_MS de quadros depois deles (`now`: o tempo do quadro mais novo). Devolve as
   * pegadas confirmadas: a caixa da atribuição piscou vermelha perto do som e não estava vermelha o tempo todo. */
  confirmLifted(now: number): PickupOutcome[] {
    const out: PickupOutcome[] = []
    while (this.misses.length && this.misses[0]!.t + LIFT_DECIDE_MS <= now) {
      const m = this.misses.shift()!
      if (this.pickupTimes.some((t) => Math.abs(t - m.t) < LIFT_SAME_SOUND_MS)) continue
      const seen = this.session.lastSeen
      if (seen === null || m.t - seen > MAX_LAYOUT_AGE_MS) continue
      const a = attribute(this.history, m.t, (x, y) => this.session.boxAtScreen(x, y))
      if (a.kind !== 'box') continue
      const inBox = (f: { points: [number, number][] }) => f.points.some(([x, y]) => this.session.boxAtScreen(x, y)?.uid === a.uid)
      const near = this.reds.filter((f) => f.t >= m.t - LIFT_WINDOW_MS[0] && f.t <= m.t + LIFT_WINDOW_MS[1])
      const before = this.reds.filter((f) => f.t >= m.t - LIFT_CLEAR_MS && f.t < m.t - LIFT_WINDOW_MS[0])
      if (!near.some(inBox) || !before.some((f) => !inBox(f))) continue
      const score = m.score
      out.push(this.onPickup({ kind: 'pickup', t: m.t, soundId: m.soundId, score, hits: [{ soundId: m.soundId, score }], lifted: true }))
    }
    return out
  }

  onPickup(e: Pickup): PickupOutcome {
    this.pickupTimes.push(e.t)
    while (this.pickupTimes.length && e.t - this.pickupTimes[0]! > LIFT_KEEP_MS) this.pickupTimes.shift()
    const seen = this.session.lastSeen
    if (seen === null || e.t - seen > MAX_LAYOUT_AGE_MS) return { kind: 'unassigned', reason: 'no-vendor', event: e }
    const a = attribute(this.history, e.t, (x, y) => this.session.boxAtScreen(x, y))
    if (a.kind === 'none') return { kind: 'unassigned', reason: a.reason, event: e }
    const box = this.session.boxByUid(a.uid)!
    // o formato da caixa nunca muda: som que nenhum item daquele tamanho faz não é dela (ruído do ambiente com o
    // cursor parado nela; um coração mutante numa caixa 2x2). Caixa cortada pela borda: tamanho incerto, vale tudo.
    const size = box.size
    const fitting = size ? this.ds.soundsOfSize(size[0], size[1]) : null
    const hits = fitting ? e.hits.filter((h) => fitting.has(h.soundId)) : e.hits
    if (hits.length === 0) return { kind: 'unassigned', reason: 'wrong-size', event: e }
    box.addHits(hits)
    this.rerank(box)
    return { kind: 'assigned', uid: box.uid, event: e }
  }

  view(): SessionView {
    const s = this.session
    return {
      geometry: s.geometry,
      rowOffset: s.rowOffset,
      extent: s.rowExtent(),
      boxes: [...s.boxes.values()].map((b) => ({
        uid: b.uid,
        col: b.col,
        row: b.row,
        w: b.w,
        h: b.h,
        clipped: b.clipped,
        label: b.label,
        picks: b.picks,
        revealed: b.revealedItem !== null,
        otherMaps: b.ranking?.otherMaps ?? false,
        candidates: (b.ranking?.candidates ?? []).map(candidateView),
        price: this.validPrice(b) !== null ? { gross: b.price!.gross, charged: b.price!.charged } : null,
        pricedCandidates: b.pricedRanking && this.validPrice(b) !== null ? b.pricedRanking.candidates.map(candidateView) : null,
        pricedOtherMaps: b.pricedRanking?.otherMaps ?? false,
      })),
    }
  }

  private rerank(box: TrackedBox): void {
    const item = box.revealedItem !== null ? this.ds.items.get(box.revealedItem) : undefined
    if (item) box.ranking = { candidates: [{ item, pct: 100 }], otherMaps: false } // o jogo mostrou o item: não há dúvida
    else box.ranking = rank(this.ds, this.profiles(), this.typeOf(box), null, box.hits(), box.size)
    this.rerankPriced(box)
  }

  /** A lista só com as pools do preço lido; null sem preço válido ou sem item do som e do tamanho naquele preço. */
  private rerankPriced(box: TrackedBox): void {
    const price = this.validPrice(box)
    if (price === null || !box.ranking) {
      box.pricedRanking = null
      return
    }
    if (box.revealedItem !== null) {
      box.pricedRanking = box.ranking // o item já é certo: o preço não muda nada
      return
    }
    const priced = rank(this.ds, this.profiles(), this.typeOf(box), price, box.hits(), box.size)
    // nenhum item do som e do tamanho naquele preço neste mapa, que a lista sem preço achou (o rank iria a outros mapas): como sem preço
    const usable = priced.candidates.length > 0 && (!priced.otherMaps || box.ranking.otherMaps)
    box.pricedRanking = usable ? priced : null
  }

  private typeOf(box: TrackedBox): number | null {
    return box.label !== null ? (this.ds.typeIds.get(box.label) ?? null) : null
  }

  private rerankPicked(): void {
    for (const box of this.session.boxes.values()) if (box.picks) this.rerank(box)
  }

  private newSession(): void {
    this.session = new VendorSession()
    this.sessions++
    this.votes.clear()
    // os near-misses e as células vermelhas eram da sessão anterior (outro vendedor, ou Limpar)
    this.misses = []
    this.reds = []
  }

  private seenLabels(): string[] {
    return [...this.session.boxes.values()].flatMap((b) => (b.label !== null ? [b.label] : []))
  }

  /** O grid do scan é o do vendedor guardado: mesma célula e mesmas colunas (a rolagem só muda a altura). */
  private sameVendorGrid(scan: GridScan): boolean {
    const g = this.session.geometry
    if (g === null || this.session.boxes.size === 0) return false
    const s = scan.geometry
    return Math.abs(s.pitch - g.pitch) <= OTHER_PITCH * g.pitch && Math.abs(s.x0 - g.x0) <= 0.5 * g.pitch
  }

  /** Outra tela com grid (ex.: Recycling Station): tantas caixas com texto e nenhum rótulo de vendedor. Não vale no
   * grid do vendedor guardado: lá, texto sem rótulo é categoria sem modelo (Medical Supplies...), não outra tela. */
  private rejectedByText(scan: GridScan, readings: LabelReading[], anyLabel: boolean): boolean {
    return this.labelsSeen && !anyLabel && readings.filter((x) => x.hasText).length >= MIN_TEXTS_TO_REJECT && !this.sameVendorGrid(scan)
  }

  /** Grid que não pode ser o vendedor guardado: célula de outro tamanho (mesmo com rótulo: o leitor lê em qualquer
   * escala) ou, depois que a página leu rótulos, grid com texto e sem rótulo em outro lugar quando o vendedor sumiu
   * há tempo (a sessão seria trocada por ele). */
  private otherScreen(scan: GridScan, readings: LabelReading[], anyLabel: boolean, t: number): boolean {
    const geom = this.session.geometry
    if (this.session.boxes.size === 0 || geom === null) return false
    if (Math.abs(scan.geometry.pitch - geom.pitch) > OTHER_PITCH * geom.pitch) return true
    if (anyLabel || this.sameVendorGrid(scan)) return false
    return this.labelsSeen && readings.some((x) => x.hasText) && this.session.isExpired(t)
  }

  /** Cada leitura vota na caixa da sessão que ocupa o mesmo retângulo da tela. Os votos ficam na identidade da caixa
   * (uid), que acompanha rolagem e reorganização, e leitura diferente recomeça a contagem. Caixa sem categoria ganha a
   * lida duas vezes seguidas. Caixa com categoria não muda de categoria: lida duas vezes seguidas como outra, é outra
   * caixa no mesmo lugar (o estoque mudou e a sessão a confundiu com a antiga), e entra como caixa nova. */
  private vote(readings: LabelReading[], t: number): void {
    const off = this.session.rowOffset
    let changed = false
    for (const r of readings) {
      if (r.label === null) continue
      const box = this.session.boxContaining(r.col, r.row + off)
      if (!box || box.col !== r.col || box.row !== r.row + off || box.w !== r.w || box.h !== r.h) continue
      if (this.castVote(box, r.label, t)) changed = true
    }
    if (changed) this.rerankPicked() // os perfis do automático podem ter mudado
  }

  /** Um voto na categoria da caixa; true se ela mudou. */
  private castVote(box: TrackedBox, label: string, t: number): boolean {
    if (box.label === label) {
      this.votes.delete(box.uid) // leitura que confirma: zera uma contestação em curso
      return false
    }
    const v = this.votes.get(box.uid)
    const n = v && v.label === label ? v.n + 1 : 1
    this.votes.set(box.uid, { label, n })
    if (n < VOTES_TO_ACCEPT) return false
    this.votes.delete(box.uid)
    if (box.label === null) box.label = label
    else this.session.replaceBox(box, label, t)
    this.labelsSeen = true
    return true
  }

  /** O nome no alto do tooltip é a categoria da caixa sob o cursor: vota nela se ela ainda não tem categoria (o tooltip
   * cobre parte da caixa, que sai incerta e sem leitura do rótulo enquanto o cursor fica nela; gravação
   * 2026-12-20-214632, 00:46:54). Só com o cursor parado nela (o tooltip da vizinha acompanha o cursor por um instante)
   * e longe da borda. */
  private voteTitle(p: FramePrice, t: number): boolean {
    if (p.title == null || !this.ds.typeIds.has(p.title) || !this.session.settled) return false
    const box = this.session.boxAtScreen(p.x, p.y)
    if (!box || box.clipped || box.label !== null || this.nearOtherBox(box, p.x, p.y) || !this.cursorRestedOn(box, t)) return false
    return this.castVote(box, p.title, t)
  }

  /** Caixa com tamanho que nenhum item tem = algo cobre o grid (ou células vazias juntadas na borda): vira célula
   * incerta. O Python só olha as caixas inteiras; aqui as cortadas também, pela largura, que o corte não muda. */
  private plausible(scan: GridScan): GridScan {
    const bad = scan.boxes.filter((b) => this.sizes.length > 0 && !this.possible(b))
    if (bad.length === 0) return scan
    const uncertain = new Set(scan.uncertain)
    for (const b of bad) for (const [c, r] of boxCells(b)) uncertain.add(cellKey(c, r))
    return { ...scan, boxes: scan.boxes.filter((b) => !bad.includes(b)), uncertain }
  }
}
