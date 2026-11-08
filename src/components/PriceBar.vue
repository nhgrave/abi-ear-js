<script setup lang="ts">
import { t, type Locale } from '../i18n'

/** Barra acima do grid: o switch "Utilizar preço para avaliar" e quantas caixas já têm preço lido. */
defineProps<{ modelValue: boolean; priced: number; total: number; locale: Locale }>()
const emit = defineEmits<{ 'update:modelValue': [boolean] }>()
</script>

<template>
  <div class="bar">
    <label class="switch">
      <input type="checkbox" role="switch" :checked="modelValue" @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)" />
      <span class="track" aria-hidden="true" />
      <span>{{ t('price.use', locale) }}</span>
    </label>
    <span class="count">{{ t('price.count', locale, { n: priced, m: total }) }}</span>
  </div>
</template>

<style scoped>
.bar {
  display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 6px 10px; border: 1px solid var(--line); border-bottom: none; border-radius: 8px 8px 0 0;
  background: var(--panel); font-size: 13px;
}
.switch { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }
.switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.track { width: 30px; height: 16px; border-radius: 8px; background: var(--gray); position: relative; transition: background 0.15s; flex: none; }
.track::after {
  content: ''; position: absolute; left: 2px; top: 2px; width: 12px; height: 12px; border-radius: 50%;
  background: var(--text); transition: left 0.15s;
}
.switch input:checked + .track { background: var(--accent); }
.switch input:checked + .track::after { left: 16px; }
.switch input:focus-visible + .track { outline: 2px solid var(--text); outline-offset: 2px; }
.count { color: var(--muted); font-size: 12px; }
</style>
