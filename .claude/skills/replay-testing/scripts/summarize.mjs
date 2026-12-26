#!/usr/bin/env node
// Resume uma rodada de replay (os .txt de replay.sh) e compara com outra, se dada.
// Uso: node summarize.mjs <pasta da rodada> [pasta da rodada anterior]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

function parse(dir) {
  const out = new Map()
  for (const f of readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}-\d+\.txt$/.test(x)).sort()) {
    const text = readFileSync(join(dir, f), 'utf8')
    const json = (re) => {
      const m = text.match(re)
      return m ? JSON.parse(m[1]) : null
    }
    const log = join(dir, f.replace(/\.txt$/, '.log'))
    out.set(f.slice(0, -4), {
      // gravação sem events.jsonl: a caixa (ou o motivo) de cada pegada, comparada com a rodada anterior
      heard: [...text.matchAll(/^(\d{4}-\d\d-\d\dT[\d:.]+Z) (\(.*?\) \d+x\d+ .*?|\? \(.*?\)), nota/gm)].map((m) => `${m[1]} ${m[2]}`),
      live: json(/^ao vivo \(\d+ pegadas no events\.jsonl\): (\{.*\})$/m),
      prices: (() => {
        const m = text.match(/^preços: (\d+) gravados em (\d+) caixas, (\d+) fora das pools, de (\d+) tooltips lidos \(leitura do preço: p95 ([\d.-]+) ms por varredura\)$/m)
        return m ? { gravados: +m[1], caixas: +m[2], 'fora das pools': +m[3], tooltips: +m[4], p95: m[5] } : null
      })(),
      revealed: (text.match(/^caixas reveladas identificadas: (\d+)\n((?:  .*\n?)*)/m) ?? [])
        .slice(1),
      leveled: Number(text.match(/^quadros com a curva dos níveis: (\d+)$/m)?.[1] ?? 0),
      failed: existsSync(log) && /FAIL|Error:/.test(readFileSync(log, 'utf8')),
    })
  }
  return out
}

const fmt = (o, keys) => (o ? keys.filter((k) => o[k] !== undefined).map((k) => `${k} ${o[k]}`).join(', ') : '-')
const delta = (now, then, keys) => {
  if (!now || !then) return ''
  const d = keys.map((k) => [k, (now[k] ?? 0) - (then[k] ?? 0)]).filter(([, v]) => v !== 0)
  return d.length ? `  [${d.map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}]` : '  [igual]'
}

const [dir, baseDir] = process.argv.slice(2)
if (!dir) {
  console.error('uso: node summarize.mjs <pasta> [pasta anterior]')
  process.exit(2)
}
const now = parse(dir)
const base = baseDir ? parse(baseDir) : new Map()
const L = ['igual', 'diferente', 'categoria diferente', 'só ao vivo', 'só no replay']
const P = ['gravados', 'caixas', 'fora das pools', 'tooltips']
console.log(`rodada ${basename(dir)}${baseDir ? ` comparada com ${basename(baseDir)}` : ''}`)
for (const [name, r] of now) {
  const b = base.get(name)
  console.log(`\n${name}${r.failed ? '  ** FALHOU: veja o .log **' : ''}`)
  if (!r.live && r.heard.length) {
    const kinds = new Map()
    for (const h of r.heard) {
      const k = h.includes(' ? (') ? h.slice(h.indexOf('? (')) : 'na caixa'
      kinds.set(k, (kinds.get(k) ?? 0) + 1)
    }
    const changed = b?.heard.length ? r.heard.filter((h) => !b.heard.includes(h)).length + Math.max(0, b.heard.length - r.heard.length) : null
    console.log(`  pegadas (sem events.jsonl): ${[...kinds].map(([k, v]) => `${k} ${v}`).join(', ')}${changed === null ? '' : changed ? `  [${changed} diferentes da rodada anterior]` : '  [igual]'}`)
  }
  if (r.live) {
    const shifted = Object.keys(r.live).find((k) => k.startsWith('igual com a linha'))
    console.log(`  contra o ao vivo: ${fmt(r.live, L)}${shifted ? ` (${shifted}: ${r.live[shifted]})` : ''}${delta(r.live, b?.live, L)}`)
  }
  if (r.prices) console.log(`  preços: ${fmt(r.prices, P)} (leitura do preço: p95 ${r.prices.p95} ms)${delta(r.prices, b?.prices, P)}`)
  if (r.revealed.length && Number(r.revealed[0]) > 0) {
    const items = r.revealed[1].trim().split('\n').map((l) => l.replace(/^.*: /, ''))
    const count = new Map(); for (const it of items) count.set(it, (count.get(it) ?? 0) + 1)
    console.log(`  caixas reveladas identificadas: ${r.revealed[0]} (${[...count].map(([k, v]) => `${k} x${v}`).join(', ')})`)
  }
  if (r.leveled || b?.leveled) console.log(`  quadros com a curva dos níveis (filtro de imagem): ${r.leveled}${b ? ` (antes ${b.leveled})` : ''}`)
}
