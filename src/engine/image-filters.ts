/** Filtros de imagem parecidos com os da NVIDIA (Freestyle / Game Filters), para medir a visão com eles nos quadros
 * gravados (sonda filters.probe e ABI_REPLAY_FILTER no replay). Só ferramentas de teste: a página não usa.
 *
 * Especificação: passos separados por vírgula, aplicados em ordem, cada um `nome=valor`:
 * bright=+20 (soma), contrast=1.3 (em volta de 128), expo=0.7 (multiplica), gamma=1.6, sat=0 (0 = preto e branco),
 * tint=0.85/0.95/1.15 (multiplica R/G/B), sharpen=1 (unsharp 3x3), vignette=0.5 (escurece os cantos).
 */
export type Img = { w: number; h: number; data: Uint8ClampedArray }
export type ImageFilter = (s: Img) => Img

const c8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

function perPixel(f: (r: number, g: number, b: number, x: number, y: number, w: number, h: number) => [number, number, number]): ImageFilter {
  return (s) => {
    const d = new Uint8ClampedArray(s.data.length)
    for (let y = 0, i = 0; y < s.h; y++) {
      for (let x = 0; x < s.w; x++, i += 4) {
        const [r, g, b] = f(s.data[i], s.data[i + 1], s.data[i + 2], x, y, s.w, s.h)
        d[i] = c8(r)
        d[i + 1] = c8(g)
        d[i + 2] = c8(b)
        d[i + 3] = 255
      }
    }
    return { w: s.w, h: s.h, data: d }
  }
}

/** Unsharp mask com desfoque de caixa 3x3: v + amount * (v - blur). */
function sharpen(amount: number): ImageFilter {
  return (s) => {
    const d = new Uint8ClampedArray(s.data)
    const { w, h } = s
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4
        for (let c = 0; c < 3; c++) {
          let sum = 0
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += s.data[i + (dy * w + dx) * 4 + c]
          d[i + c] = c8(s.data[i + c] + amount * (s.data[i + c] - sum / 9))
        }
      }
    }
    return { w, h, data: d }
  }
}

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b

function step(name: string, value: string): ImageFilter {
  const k = Number(value)
  switch (name) {
    case 'bright':
      return perPixel((r, g, b) => [r + k, g + k, b + k])
    case 'contrast':
      return perPixel((r, g, b) => [(r - 128) * k + 128, (g - 128) * k + 128, (b - 128) * k + 128])
    case 'expo':
      return perPixel((r, g, b) => [r * k, g * k, b * k])
    case 'gamma':
      return perPixel((r, g, b) => [255 * (r / 255) ** k, 255 * (g / 255) ** k, 255 * (b / 255) ** k])
    case 'sat':
      return perPixel((r, g, b) => {
        const l = lum(r, g, b)
        return [l + (r - l) * k, l + (g - l) * k, l + (b - l) * k]
      })
    case 'tint': {
      const [kr, kg, kb] = value.split('/').map(Number)
      return perPixel((r, g, b) => [r * kr, g * kg, b * kb])
    }
    case 'sharpen':
      return sharpen(k)
    case 'vignette':
      return perPixel((r, g, b, x, y, w, h) => {
        const dx = (x - w / 2) / (w / 2)
        const dy = (y - h / 2) / (h / 2)
        const f = 1 - k * Math.min(1, (dx * dx + dy * dy) / 2)
        return [r * f, g * f, b * f]
      })
    default:
      throw new Error(`filtro desconhecido: ${name}`)
  }
}

/** O filtro de uma especificação como "sat=1.6,contrast=1.2"; vazia = identidade. */
export function parseFilter(spec: string): ImageFilter {
  const steps = spec
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [name, value] = x.split('=')
      return step(name, value ?? '')
    })
  return (s) => steps.reduce((a, f) => f(a), s)
}

/** Os filtros da sonda: cada um em intensidades leves a fortes, e combinações como as dos presets. */
export const FILTER_BANK: [string, string][] = [
  ['original', ''],
  ['brilho +20', 'bright=20'],
  ['brilho +40', 'bright=40'],
  ['brilho +70', 'bright=70'],
  ['brilho -10', 'bright=-10'],
  ['brilho -20', 'bright=-20'],
  ['contraste 0.7', 'contrast=0.7'],
  ['contraste 1.3', 'contrast=1.3'],
  ['contraste 1.6', 'contrast=1.6'],
  ['exposição 0.7', 'expo=0.7'],
  ['exposição 1.4', 'expo=1.4'],
  ['exposição 1.8', 'expo=1.8'],
  ['gama 0.6', 'gamma=0.6'],
  ['gama 0.8', 'gamma=0.8'],
  ['gama 1.25', 'gamma=1.25'],
  ['gama 1.6', 'gamma=1.6'],
  ['saturação 0', 'sat=0'],
  ['saturação 0.5', 'sat=0.5'],
  ['saturação 2.5', 'sat=2.5'],
  ['tom frio', 'tint=0.85/0.95/1.15'],
  ['tom verde', 'tint=0.9/1.15/0.9'],
  ['nitidez 1', 'sharpen=1'],
  ['nitidez 2', 'sharpen=2'],
  ['vinheta 0.5', 'vignette=0.5'],
  ['vinheta 0.7', 'vignette=0.7'],
  ['preset vívido', 'sat=1.6,contrast=1.2'],
  ['preset mais claro', 'expo=1.3,gamma=0.85'],
  ['preset detalhes', 'sharpen=1,contrast=1.15'],
  ['preset noite', 'gamma=0.6,bright=15,sat=1.3'],
  ['preset P&B', 'sat=0,contrast=1.2'],
]
