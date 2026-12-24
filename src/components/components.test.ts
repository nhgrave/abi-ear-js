/** O que as peças da página escrevem, renderizadas no servidor (sem DOM). */
import { describe, expect, it } from 'vitest'
import { createSSRApp, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { t } from '../i18n'
import type { BoxView } from '../engine/view'
import type { RuntimeState } from '../live/runtime'
import BoxDetails from './BoxDetails.vue'
import Indicators from './Indicators.vue'
import PickupStatus from './PickupStatus.vue'

const render = (c: Component, props: Record<string, unknown>) => renderToString(createSSRApp(c, props))

const box = (over: Partial<BoxView>): BoxView => ({ uid: 1, col: 0, row: 0, w: 2, h: 1, clipped: false, label: null, picks: 0, candidates: [], otherMaps: false, revealed: false, price: null, pricedCandidates: null, pricedOtherMaps: false, ...over })

const health: RuntimeState['health'] = {
  audio: { level: 'yellow', reason: 'audio.low' },
  screen: { level: 'green', reason: 'screen.ok' },
  vendor: { level: 'gray', reason: 'vendor.none' },
  cursor: { level: 'red', reason: 'cursor.missing' },
}

describe('BoxDetails', () => {
  it('asks to pick the box up only while nothing is known about it', async () => {
    expect(await render(BoxDetails, { box: box({}), locale: 'en' })).toContain(t('panel.notPicked', 'en'))
  })
  it('lists the item of a revealed box without asking to pick it up', async () => {
    const jack = { itemId: 1, name: 'Portable Jack', pct: 100, rarity: 4, icon: null }
    const html = await render(BoxDetails, { box: box({ revealed: true, candidates: [jack] }), locale: 'en' })
    expect(html).toContain('Portable Jack')
    expect(html).not.toContain(t('panel.notPicked', 'en'))
  })
})

describe('PickupStatus', () => {
  it('is a live region with the last pickup and the reasons of the yellow and red indicators only', async () => {
    const html = await render(PickupStatus, { lastPickup: null, health, locale: 'en' })
    expect(html).toContain('role="status"')
    expect(html).toContain(t('pickup.none', 'en'))
    expect(html).toContain(t('audio.low', 'en'))
    expect(html).toContain(t('cursor.missing', 'en'))
    expect(html).not.toContain(t('screen.ok', 'en'))
    expect(html).not.toContain(t('vendor.none', 'en'))
  })
})

describe('Indicators', () => {
  it('hides the dots from screen readers and writes every reason as text', async () => {
    const html = await render(Indicators, { health, locale: 'en' })
    expect(html.match(/class="dot"[^>]*aria-hidden="true"/g)).toHaveLength(4)
    expect(html.match(/class="sr-only"/g)).toHaveLength(4)
    expect(html).toContain(t('vendor.none', 'en'))
  })
})
