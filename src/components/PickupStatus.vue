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
  <!-- as regiões ficam sempre na página (o leitor de tela só anuncia mudanças de uma região que já existe), uma para
       a pegada e outra para os avisos: juntas, cada aviso que muda faria reler a pegada. Os avisos ficam na mesma
       linha da pegada, para não empurrar o grid para baixo quando aparecem -->
  <div class="status">
    <p role="status" :class="{ warn: lastPickup?.outcome === 'unassigned' }">{{ pickupText }}</p>
    <p role="status" class="alerts">
      <span v-for="k in alerts" :key="k" :class="health[k].level">
        <strong>{{ t(`ind.${k}` as MessageKey, locale) }}:</strong> {{ t(health[k].reason as MessageKey, locale) }}
      </span>
    </p>
  </div>
</template>

<style scoped>
.status { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 16px; min-height: 1.5em; margin-bottom: 8px; font-size: 14px; }
p { margin: 0; }
.alerts { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.alerts:empty { display: none; }
.warn, .yellow { color: var(--yellow); }
.red { color: var(--red); }
</style>
