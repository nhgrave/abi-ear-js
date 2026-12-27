/** Como cada caixa aparece no grid espelhado (spec 8.6). */
import type { BoxView, CandidateView } from '../engine/view'

/** Cores de raridade do jogo, as mesmas do app desktop. A base do Merchant não tem itens de raridade 2 (verde). */
export const RARITY_COLORS: Record<number, string> = { 1: '#9e9e9e', 3: '#2196f3', 4: '#9c27b0', 5: '#ffb300', 6: '#e53935' }
const UNKNOWN_RARITY = '#5a5a5a'

export type BoxDisplay = {
  text: string
  pct: number | null
  count: number // candidatos: mais de um vira o selo "+N"
  color: string | null // raridade do item mais provável; null antes de pegar
  edge: { high: string; low: string } | null // candidatos de raridades diferentes: caixa cortada na diagonal, a maior no canto superior esquerdo e a menor no inferior direito
  icon: string | null // só sobrou um item: a imagem no lugar do texto
  hint: boolean // ainda não pega: o texto é a categoria lida (apagado), não um item
  priceTag: string | null // preço bruto abreviado ("350k"), só com o switch "usar preço" ligado e preço lido
}

/** Preço bruto em milhares: "6k", "270k" (os preços das pools são múltiplos de 1.000). */
export function priceTag(gross: number): string {
  return `${Math.round(gross / 1000)}k`
}

const color = (rarity: number) => RARITY_COLORS[rarity] ?? UNKNOWN_RARITY

// 100% só com um item: com outro possível, arredondar para 100 esconderia que ele existe
const roundPct = (pct: number, count: number) => (count > 1 ? Math.min(99, Math.round(pct)) : Math.round(pct))

/** A porcentagem escrita no painel, com o mesmo arredondamento do grid. `count`: quantos candidatos a lista tem. */
export function pctLabel(pct: number, count: number): string {
  return pct < 1 ? '<1%' : `${roundPct(pct, count)}%`
}

/** A lista de itens que a página mostra para a caixa, no grid e no painel: com o switch "usar preço" ligado e preço
 * lido, a das pools daquele preço (com a nota de outros mapas dela); senão, a de sempre. */
export function shownList(b: BoxView, usePrice: boolean): { candidates: CandidateView[]; otherMaps: boolean } {
  return usePrice && b.pricedCandidates ? { candidates: b.pricedCandidates, otherMaps: b.pricedOtherMaps } : { candidates: b.candidates, otherMaps: b.otherMaps }
}

/** Como a caixa aparece no grid. `usePrice`: o switch "Utilizar preço para avaliar"; ligado, a caixa com preço lido
 * mostra os itens só das pools daquele preço e a etiqueta do preço. */
export function boxDisplay(b: BoxView, usePrice = false): BoxDisplay {
  const tag = usePrice && b.price ? priceTag(b.price.gross) : null
  const { candidates } = shownList(b, usePrice)
  // o tamanho já está no desenho do grid; antes de pegar, a categoria lida é o que diz mais
  // a caixa revelada pelo jogo já tem o item: aparece como uma caixa pega
  if (b.picks === 0 && !b.revealed) return { text: b.label ?? '', pct: null, count: 0, color: null, edge: null, icon: null, hint: true, priceTag: tag }
  const top = candidates[0]
  if (!top) return { text: '?', pct: null, count: 0, color: null, edge: null, icon: null, hint: false, priceTag: tag }
  const rarities = candidates.map((c) => c.rarity)
  const [hi, lo] = [Math.max(...rarities), Math.min(...rarities)]
  return {
    text: top.name,
    pct: roundPct(top.pct, candidates.length),
    count: candidates.length,
    color: color(top.rarity),
    edge: hi !== lo ? { high: color(hi), low: color(lo) } : null,
    // a imagem diz "é este": só quando não sobrou outro item, por menor que seja a chance dele
    icon: candidates.length === 1 ? top.icon : null,
    hint: false,
    priceTag: tag,
  }
}
