<script setup lang="ts">
import { computed } from 'vue'
import { t, type Locale } from '../i18n'

const props = defineProps<{ version: string; syncedAt: string | null; resolution: [number, number] | null; locale: Locale }>()
const date = computed(() => (props.syncedAt ? props.syncedAt.slice(0, 10) : '?'))
const untested = computed(() => props.resolution && (props.resolution[0] !== 1920 || props.resolution[1] !== 1080))
</script>

<template>
  <footer class="footer">
    <p v-if="untested && resolution" class="muted">{{ t('footer.untested', locale, { w: resolution[0], h: resolution[1] }) }}</p>
    <p class="muted">{{ t('footer.base', locale, { version, date }) }} {{ t('footer.credits', locale) }}</p>
    <p class="muted">{{ t('footer.passive', locale) }}</p>
  </footer>
</template>

<style scoped>
.footer { display: grid; gap: 4px; font-size: 13px; }
p { margin: 0; }
.muted { color: var(--muted); }
</style>
