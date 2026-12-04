import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Dataset } from './dataset'

// a base publicada (1.0.0.151.24); o perfil 5 é Northridge/TV Station/Aeroporto no modo Proibido
const ds = new Dataset(JSON.parse(readFileSync('public/data/merchant.json', 'utf8')))
const type = (name: string) => ds.typeIds.get(name)!

describe('pool prices', () => {
  it('lists the distinct pool prices, all multiples of 1000', () => {
    expect(ds.poolPrices.size).toBe(19)
    expect([...ds.poolPrices].every((p) => p % 1000 === 0)).toBe(true)
    expect(Math.min(...ds.poolPrices)).toBe(6000)
    expect(Math.max(...ds.poolPrices)).toBe(550000)
  })

  it('tells whether a category has a pool at a price in the profiles in use', () => {
    expect(ds.hasPoolAt([5], type('Uncommon Mystery Cargo'), 270000)).toBe(true) // o bruto do tooltip
    expect(ds.hasPoolAt([5], type('Uncommon Mystery Cargo'), 216000)).toBe(false) // o cobrado com desconto
    expect(ds.hasPoolAt([5], type('Mystery Cargo'), 350000)).toBe(false)
    expect(ds.hasPoolAt([1, 5], null, 350000)).toBe(true) // sem categoria lida: qualquer uma
  })
})
