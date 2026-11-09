<script setup lang="ts">
import { t, type Locale } from '../i18n'
import type { BoxView } from '../engine/view'
import { computed } from 'vue'
import { RARITY_COLORS, shownList } from '../view/format'

const props = defineProps<{ box: BoxView; locale: Locale; usePrice?: boolean }>()
// a mesma lista do grid: com o switch de preço ligado e preço lido, só as pools daquele preço
const list = computed(() => shownList(props.box, props.usePrice ?? false))
// preço com o separador de milhar do idioma da página ("270.000" / "270,000")
const money = (v: number) => v.toLocaleString(props.locale === 'pt' ? 'pt-BR' : 'en-US')
</script>

<template>
  <aside class="details">
    <h2>{{ t('panel.title', locale) }}</h2>
    <p class="meta">
      {{ t('panel.category', locale) }}: <strong>{{ box.label ?? t('panel.categoryUnknown', locale) }}</strong>
      · {{ t('panel.size', locale) }}: {{ box.w }}x{{ box.h }}
      <template v-if="box.picks > 0"> · {{ t('panel.picks', locale) }}: {{ box.picks }}</template>
    </p>
    <p v-if="box.price" class="meta">
      {{ t('panel.price', locale) }}: <strong>{{ money(box.price.gross) }}</strong>
      <template v-if="box.price.charged !== null"> ({{ t('panel.charged', locale, { v: money(box.price.charged) }) }})</template>
    </p>
    <p v-if="box.picks === 0">{{ t('panel.notPicked', locale) }}</p>
    <p v-else-if="list.candidates.length === 0">{{ t('panel.none', locale) }}</p>
    <template v-else>
      <p v-if="list.sizeRelaxed" class="note">{{ t('panel.sizeRelaxed', locale) }}</p>
      <ul>
        <li v-for="c in list.candidates" :key="c.itemId">
          <img v-if="c.icon" :src="c.icon" alt="" :style="{ borderColor: RARITY_COLORS[c.rarity] ?? '#5a5a5a' }" />
          <span class="label">{{ c.name }}</span>
          <span class="bar"><span :style="{ width: `${c.pct}%`, background: RARITY_COLORS[c.rarity] ?? '#5a5a5a' }" /></span>
          <span class="pct">{{ c.pct < 1 ? '<1' : Math.round(c.pct) }}%</span>
        </li>
      </ul>
    </template>
  </aside>
</template>

<style scoped>
.details { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; min-width: 0; }
h2 { font-size: 16px; margin: 0 0 4px; }
.meta, .note { color: var(--muted); font-size: 13px; margin: 0 0 10px; }
.meta strong { color: var(--text); font-weight: 600; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
li { display: grid; grid-template-columns: 28px 1fr 80px 40px; align-items: center; gap: 8px; font-size: 13px; }
img { width: 28px; height: 28px; object-fit: contain; border: 1px solid; border-radius: 4px; background: #14161b; }
.bar { height: 8px; background: var(--line); border-radius: 4px; overflow: hidden; }
.bar span { display: block; height: 100%; }
.pct { text-align: right; font-variant-numeric: tabular-nums; }
</style>
