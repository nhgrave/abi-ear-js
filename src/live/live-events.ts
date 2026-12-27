/** O que a análise ao vivo fez, para quem quiser registrar (o gravador do modo local salva no events.jsonl de cada
 * gravação). Os instantes são epoch ms no relógio da página, o mesmo dos quadros e do áudio gravados. */
import type { Ranking } from '../engine/candidates'
import type { PickupOutcome, PriceAssigned } from '../engine/controller'
import type { TrackedBox } from '../engine/session'

type BoxInfo = { col: number; row: number; w: number; h: number; label: string | null }
type HealthMap = Record<string, { level: string; reason: string }>
/** Os itens da lista da caixa, como a página mostra (os primeiros; pct arredondado a 0,1). */
type ListItem = { name: string; pct: number }
/** O que a página sabe de uma caixa: os sons ouvidos nela (média e vezes) e a lista que eles dão. */
export type BoxSnapshot = BoxInfo & {
  picks: number
  sounds: { sound: string; score: number; n: number }[]
  candidates: ListItem[]
  otherMaps?: true
  price?: { gross: number; charged: number | null }
  priced?: ListItem[]
  revealed?: string
}

export const LIST_ITEMS = 5 // itens da lista no registro: o bastante para ver o que entrou de errado

export type LiveEvent =
  | {
      type: 'pickup'
      t: number
      sound: string
      score: number
      outcome: PickupOutcome['kind']
      reason: string | null
      box: BoxInfo | null
      lifted?: true // som abaixo do limite confirmado pela caixa levantada (vermelha)
      hits?: { sound: string; score: number }[] // todos os sons que entraram na pegada (empates com o melhor)
      picks?: number // pegadas na caixa com esta
      candidates?: ListItem[] // a lista da caixa depois desta pegada
    }
  | { type: 'near-miss'; t: number; sound: string; score: number }
  | { type: 'price'; t: number; box: BoxInfo; gross: number; charged: number | null }
  | { type: 'health'; t: number; health: HealthMap }
  | { type: 'problems'; t: number; problems: string[] }
  /** O estado da sessão do vendedor: no começo da gravação (o que veio de antes dela), ao limpar e quando a página
   * troca de sessão sozinha (outro vendedor ou estoque muito mudado). Só as caixas com dados. */
  | { type: 'session'; t: number; reason: 'start' | 'clear' | 'new'; profiles: number[]; boxes: BoxSnapshot[] }

const list = (r: Ranking | null): ListItem[] =>
  (r?.candidates ?? []).slice(0, LIST_ITEMS).map((c) => ({ name: c.item.name, pct: Math.round(c.pct * 10) / 10 }))

/** Uma caixa da sessão para o registro; `soundName` dá o nome do som pelo id. */
export function boxSnapshot(b: TrackedBox, soundName: (id: number) => string, itemName: (id: number) => string): BoxSnapshot {
  const sounds = [...b.soundScores]
    .filter(([, v]) => v.length > 0)
    .map(([id, v]) => ({ sound: soundName(id), score: Math.round((v.reduce((a, c) => a + c, 0) / v.length) * 1000) / 1000, n: v.length }))
    .sort((a, c) => c.score - a.score)
  return {
    col: b.col,
    row: b.row,
    w: b.w,
    h: b.h,
    label: b.label,
    picks: b.picks,
    sounds,
    candidates: list(b.ranking),
    ...(b.ranking?.otherMaps && { otherMaps: true as const }),
    ...(b.price && { price: { gross: b.price.gross, charged: b.price.charged } }),
    ...(b.pricedRanking && { priced: list(b.pricedRanking) }),
    ...(b.revealedItem !== null && { revealed: itemName(b.revealedItem) }),
  }
}

/** `timeOrigin` converte o tempo da pegada (ms de performance.now) para epoch. `soundName` (opcional) registra
 * todos os sons da pegada; com a caixa da sessão, vão também as pegadas e a lista dela. */
export function pickupEvent(
  out: PickupOutcome,
  sound: string,
  box: (BoxInfo & Partial<Pick<TrackedBox, 'picks' | 'ranking'>>) | null,
  timeOrigin: number,
  soundName?: (id: number) => string,
): LiveEvent {
  return {
    type: 'pickup',
    t: timeOrigin + out.event.t,
    sound,
    score: out.event.score,
    outcome: out.kind,
    reason: out.kind === 'unassigned' ? out.reason : null,
    box: box && { col: box.col, row: box.row, w: box.w, h: box.h, label: box.label },
    ...(out.event.lifted && { lifted: true as const }),
    ...(soundName && { hits: out.event.hits.map((h) => ({ sound: soundName(h.soundId), score: h.score })) }),
    ...(box?.picks !== undefined && { picks: box.picks }),
    ...(box?.ranking !== undefined && { candidates: list(box.ranking) }),
  }
}

/** Preço do tooltip gravado numa caixa; `t` já em epoch ms (o tempo do quadro). */
export function priceEvent(a: PriceAssigned, t: number): LiveEvent {
  return { type: 'price', t, box: { ...a.box }, gross: a.gross, charged: a.charged }
}

export class LiveEvents {
  private listeners = new Set<(e: LiveEvent) => void>()
  private health: { t: number; json: string; value: HealthMap } | null = null
  private problems: { t: number; json: string; value: string[] } | null = null

  /** Assina os eventos; quem chega recebe na hora a saúde e os avisos atuais. Devolve o cancelamento. */
  on(fn: (e: LiveEvent) => void): () => void {
    this.listeners.add(fn)
    if (this.health) fn({ type: 'health', t: this.health.t, health: this.health.value })
    if (this.problems) fn({ type: 'problems', t: this.problems.t, problems: this.problems.value })
    return () => void this.listeners.delete(fn)
  }

  emit(e: LiveEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(e)
      } catch {
        /* quem registra não derruba a análise */
      }
    }
  }

  /** Saúde e avisos como estão agora: viram evento só quando mudam. */
  state(t: number, health: HealthMap, problems: readonly string[]): void {
    const hj = JSON.stringify(health)
    if (hj !== this.health?.json) {
      this.health = { t, json: hj, value: JSON.parse(hj) }
      this.emit({ type: 'health', t, health: this.health.value })
    }
    const pj = JSON.stringify(problems)
    if (pj !== this.problems?.json) {
      this.problems = { t, json: pj, value: [...problems] }
      this.emit({ type: 'problems', t, problems: this.problems.value })
    }
  }
}
