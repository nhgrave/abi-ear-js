<script setup lang="ts">
import { computed } from 'vue'
import { t, type Locale, type MessageKey } from '../i18n'
import type { LastPickup, RuntimeState } from '../live/runtime'

/** O resultado da última pegada, acima do grid, e o motivo de cada indicador amarelo ou vermelho. */
const props = defineProps<{ lastPickup: LastPickup | null; health: RuntimeState['health']; locale: Locale }>()
const pickupText = computed(() => {
  const p = props.lastPickup
  if (!p) return t('pickup.none', props.locale)
  const vars = { sound: p.sound, score: p.score.toFixed(2) }
  if (p.outcome === 'assigned') return t('pickup.assigned', props.locale, vars)
  return t('pickup.unassigned', props.locale, { ...vars, reason: t(`reason.${p.reason}` as MessageKey, props.locale) })
})
const order = ['audio', 'screen', 'vendor', 'cursor'] as const
const alerts = computed(() => order.filter((k) => props.health[k].level === 'yellow' || props.health[k].level === 'red'))
</script>

<template>
  <!-- o elemento fica sempre na página: o leitor de tela só anuncia mudanças de uma região que já existe -->
  <div class="status" role="status">
    <p :class="{ warn: lastPickup?.outcome === 'unassigned' }">{{ pickupText }}</p>
    <p v-for="k in alerts" :key="k" :class="health[k].level">
      <strong>{{ t(`ind.${k}` as MessageKey, locale) }}:</strong> {{ t(health[k].reason as MessageKey, locale) }}
    </p>
  </div>
</template>

<style scoped>
.status { display: grid; gap: 4px; margin-bottom: 8px; font-size: 14px; }
p { margin: 0; }
.warn, .yellow { color: var(--yellow); }
.red { color: var(--red); }
</style>
