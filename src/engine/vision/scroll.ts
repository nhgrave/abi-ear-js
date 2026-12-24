/** Deslocamento vertical (em linhas) entre dois scans, casando o layout das caixas.
 * Correlação de fase sofre aliasing de uma célula inteira porque o grid é periódico;
 * o padrão de caixas (posição + tamanho) não é. */
import type { BoxRect } from './types'

export const MAX_SHIFT = 12
export const MIN_MATCH_FRACTION = 0.4

const boxKey = (col: number, row: number, w: number, h: number) => `${col},${row},${w},${h}`

/** Categoria lida de cada caixa, pela célula de tela do canto ("c,r"); null ou ausente: não lida. */
export type ScanLabels = ReadonlyMap<string, string | null>

/** O que o scan atual enxerga: as linhas do grid na tela e as células cobertas (tooltip, arrasto: "c,r"). */
export type ScanView = { rows: number; uncertain: ReadonlySet<string> }

/** k tal que a caixa na linha r de `prev` está na linha r + k em `curr`. null se incerto. Com as categorias lidas
 * dos dois scans, uma caixa só casa com outra da mesma categoria (ou sem categoria lida em um dos lados): num estoque
 * repetitivo, fileiras de caixas do mesmo formato explicam vários deslocamentos e só a categoria diz qual foi. */
export function estimateRowShift(
  prev: readonly BoxRect[],
  curr: readonly BoxRect[],
  maxShift = MAX_SHIFT,
  prevLabels?: ScanLabels,
  currLabels?: ScanLabels,
  currView?: ScanView,
): number | null {
  const a = prev.filter((b) => !b.clipped)
  const c = new Map(curr.filter((b) => !b.clipped).map((b) => [boxKey(b.col, b.row, b.w, b.h), b]))
  if (a.length === 0 || c.size === 0) return null
  const sameCategory = (p: BoxRect, q: BoxRect) => {
    const lp = prevLabels?.get(`${p.col},${p.row}`) ?? null
    const lq = currLabels?.get(`${q.col},${q.row}`) ?? null
    return lp === null || lq === null || lp === lq
  }
  // com a vista do scan atual, a fração conta só as caixas de antes que, deslocadas, caem inteiras na tela e fora das
  // células cobertas (as outras não têm com o que comparar: um tooltip grande deixava a rolagem certa abaixo de 40%)
  const visible = (b: BoxRect, k: number): boolean => {
    if (!currView) return true
    if (b.row + k < 0 || b.row + k + b.h > currView.rows) return false
    for (let r = b.row + k; r < b.row + k + b.h; r++) for (let col = b.col; col < b.col + b.w; col++) if (currView.uncertain.has(`${col},${r}`)) return false
    return true
  }
  let bestK: number | null = null
  let bestN = 0
  let bestSeen = 0
  let tied = false
  for (let k = -maxShift; k <= maxShift; k++) {
    let n = 0
    let seen = 0
    for (const b of a) {
      const q = c.get(boxKey(b.col, b.row + k, b.w, b.h))
      if (q !== undefined && sameCategory(b, q)) n++
      if (visible(b, k)) seen++
    }
    if (n > bestN) {
      bestK = k
      bestN = n
      bestSeen = seen
      tied = false
    } else if (n === bestN && n > 0) tied = true
  }
  // dois deslocamentos explicando o mesmo tanto (leituras parciais, como no arrasto) não decidem a rolagem: quem
  // chama compara com o layout guardado inteiro (o Python fica com o menor deslocamento)
  const base = currView ? Math.min(bestSeen, c.size) : Math.min(a.length, c.size)
  if (tied || bestN < 2 || bestN < MIN_MATCH_FRACTION * base) return null
  return bestK
}
