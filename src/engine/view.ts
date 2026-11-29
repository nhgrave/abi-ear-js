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
  otherMaps: boolean // o mapa não tinha item com o som e o tamanho: a lista vem de todos os mapas
  revealed: boolean // o jogo revelou o item (a imagem dentro da caixa): o único candidato, mesmo sem pegada
  price: { gross: number; charged: number | null } | null // preço lido no tooltip, só se alguma pool tem esse preço
  pricedCandidates: CandidateView[] | null // itens só das pools daquele preço (o switch "usar preço"); null sem preço
  pricedOtherMaps: boolean // a lista com preço veio de todos os mapas (só quando a sem preço também veio)
}

export type SessionView = {
  geometry: GridGeometry | null
  rowOffset: number
  extent: [number, number] // linhas de conteúdo [primeira, última + 1] já vistas
  boxes: BoxView[]
}
