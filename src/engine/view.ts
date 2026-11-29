/** Retrato simples da sessão para a interface (o Controller produz, os componentes só leem). */
import type { GridGeometry } from './vision/types'

export type CandidateView = { itemId: number; name: string; pct: number; rarity: number; icon: string | null }

export type BoxView = {
  uid: number
  col: number
  row: number // linha de conteúdo
  w: number
  h: number
  clipped: boolean
  label: string | null // categoria lida
  picks: number
  candidates: CandidateView[]
  sizeRelaxed: boolean
  revealed: boolean // o jogo revelou o item (a imagem dentro da caixa): o único candidato, mesmo sem pegada
  price: { gross: number; charged: number | null } | null // preço lido no tooltip, só se alguma pool tem esse preço
  pricedCandidates: CandidateView[] | null // itens só das pools daquele preço (o switch "usar preço"); null sem preço
  pricedSizeRelaxed: boolean // a lista com preço ignorou o tamanho (só quando a sem preço também ignorou)
}

export type SessionView = {
  geometry: GridGeometry | null
  rowOffset: number
  extent: [number, number] // linhas de conteúdo [primeira, última + 1] já vistas
  boxes: BoxView[]
}
