/** Células vermelhas do grid do vendedor: o lugar de onde o jogador levantou uma caixa (pegou e está segurando).
 *
 * Na gravação 2026-11-13-202426 o fundo da caixa levantada fica em RGB ~55/18/16 e o de uma célula comum em
 * ~18/20/20. Só o quarto de baixo de cada célula é lido: em cima ficam o rótulo e o ícone do baú. */
import type { GridGeometry } from './types'
import type { Rgba } from './vendor-tab'

export const RED_MIN = 35 // vermelho médio mínimo
export const RED_RATIO = 2 // o vermelho é pelo menos tanto vezes o verde e o azul (levantada ~3x; dourado ~1,3x)
const STEP = 3 // px entre as amostras

/** Centros (x, y na tela) das células vermelhas visíveis do grid. */
export function redCells(img: Rgba, g: GridGeometry): [number, number][] {
  const x0 = img.x0 ?? 0
  const out: [number, number][] = []
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      const cx = g.x0 + c * g.pitch
      const cy = g.y0 + r * g.pitch
      const ya = Math.round(cy + 0.72 * g.pitch)
      const yb = Math.round(cy + 0.92 * g.pitch)
      const xa = Math.round(cx + 0.1 * g.pitch)
      const xb = Math.round(cx + 0.9 * g.pitch)
      let sr = 0
      let sg = 0
      let sb = 0
      let n = 0
      for (let y = ya; y < yb; y += STEP) {
        if (y < 0 || y >= img.h) continue
        for (let x = xa; x < xb; x += STEP) {
          const lx = x - x0
          if (lx < 0 || lx >= img.w) continue
          const i = 4 * (y * img.w + lx)
          sr += img.data[i]!
          sg += img.data[i + 1]!
          sb += img.data[i + 2]!
          n++
        }
      }
      if (n === 0) continue
      const [mr, mg, mb] = [sr / n, sg / n, sb / n]
      if (mr >= RED_MIN && mr >= RED_RATIO * Math.max(mg, mb)) out.push([cx + g.pitch / 2, cy + g.pitch / 2])
    }
  }
  return out
}
