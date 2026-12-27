<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import AppFooter from './components/AppFooter.vue'
import BoxDetails from './components/BoxDetails.vue'
import Indicators from './components/Indicators.vue'
import PickupStatus from './components/PickupStatus.vue'
import PriceBar from './components/PriceBar.vue'
import ProfileSelect from './components/ProfileSelect.vue'
import SetupGuide from './components/SetupGuide.vue'
import VendorGrid from './components/VendorGrid.vue'
import { profileOptions } from './engine/profiles'
import { detectLocale, t, type Locale } from './i18n'
import { createRuntime } from './live/runtime'

const LOCALE_KEY = 'abi-ear.locale'
function initialLocale(): Locale {
  try {
    const v = localStorage.getItem(LOCALE_KEY)
    if (v === 'pt' || v === 'en') return v
  } catch { /* sem armazenamento */ }
  return detectLocale()
}

const locale = ref<Locale>(initialLocale())
const setLocale = (l: Locale) => {
  locale.value = l
  document.documentElement.lang = l === 'pt' ? 'pt-BR' : 'en'
  try { localStorage.setItem(LOCALE_KEY, l) } catch { /* sem armazenamento */ }
}
// gravação: só com npm run dev; o Vite remove este ramo (e o chunk) do build publicado
const DevRecorder = import.meta.env.DEV ? defineAsyncComponent(() => import('./dev/DevRecorder.vue')) : null
const rt = createRuntime()
const s = rt.state
const selected = ref<number | null>(null)
const options = computed(() => (s.loading || !rt.dataset() ? [] : profileOptions(rt.dataset()!)))
const selectedBox = computed(() => s.view.boxes.find((b) => b.uid === selected.value) ?? null)
// a caixa que acabou de ser pega aparece no painel sem precisar clicar
watch(
  () => s.lastPickup,
  (p) => {
    if (p?.uid != null) selected.value = p.uid
  },
)
// o endereço acompanha o exemplo, para o link poder ser copiado
const setPreviewParam = (on: boolean) => {
  const url = new URL(location.href)
  url.searchParams.delete('preview')
  const rest = url.searchParams.toString()
  url.search = on ? (rest ? `?preview&${rest}` : '?preview') : rest
  history.replaceState(null, '', url)
}
async function openExample(selectBox = true) {
  selected.value = null
  await rt.showExample(selectBox)
  if (s.example) setPreviewParam(true)
}
function leaveExample() {
  rt.leaveExample()
  selected.value = null
  setPreviewParam(false)
}
function start() {
  if (s.example) leaveExample()
  rt.start()
}
// o que o "Limpar" apagaria: as caixas, a última pegada ou o exemplo
const canClear = computed(() => s.example || s.view.boxes.length > 0 || s.lastPickup !== null)
function clear() {
  if (s.example) return leaveExample()
  rt.clear()
  selected.value = null
}
const helpLines = ['help.pick', 'help.category', 'help.color', 'help.icon', 'help.revealed', 'help.price', 'help.badge', 'help.dashed'] as const
// "Utilizar preço para avaliar": sempre começa desligado e não é salvo
const usePrice = ref(false)
const pricedCount = computed(() => s.view.boxes.filter((b) => b.price !== null).length)

onMounted(async () => {
  setLocale(locale.value)
  await rt.load()
  // ?preview abre o exemplo direto (link para mandar a alguém); ?preview=help mostra a ajuda em vez de uma caixa
  const q = new URLSearchParams(location.search).get('preview')
  if (q !== null) await openExample(q !== 'help')
})
</script>

<template>
  <div class="page">
    <header class="top">
      <div class="brand">
        <h1>{{ t('title', locale) }}</h1>
        <p v-if="!s.sharing" class="tagline">{{ t('tagline', locale) }}</p>
      </div>
      <div class="controls">
        <Indicators :health="s.health" :locale="locale" />
        <ProfileSelect :options="options" :model-value="s.profile" :locale="locale" @update:model-value="rt.setProfile" />
        <button v-if="!s.sharing" class="primary" :disabled="!s.ready || s.starting" @click="start">{{ t('start', locale) }}</button>
        <button v-else @click="rt.stop">{{ t('stop', locale) }}</button>
        <button v-if="!s.sharing && !s.example" :disabled="!s.ready" @click="openExample()">{{ t('example.open', locale) }}</button>
        <button :disabled="!canClear" @click="clear">{{ t('clear', locale) }}</button>
        <select class="lang" :value="locale" :aria-label="t('language', locale)" @change="setLocale(($event.target as HTMLSelectElement).value as Locale)">
          <option value="pt">PT</option>
          <option value="en">EN</option>
        </select>
      </div>
    </header>

    <div v-if="s.problems.length" role="alert">
      <ul class="problems">
        <li v-for="p in s.problems" :key="p">{{ t(p, locale) }}</li>
      </ul>
    </div>

    <div v-if="s.example" class="example">
      <span>{{ t('example.banner', locale) }}</span>
      <button @click="leaveExample">{{ t('example.leave', locale) }}</button>
    </div>

    <SetupGuide v-if="!s.sharing && s.view.boxes.length === 0" :locale="locale" />

    <main class="main">
      <div class="gridcol">
        <PickupStatus :last-pickup="s.lastPickup" :health="s.health" :locale="locale" />
        <PriceBar v-if="s.view.boxes.length" v-model="usePrice" :priced="pricedCount" :total="s.view.boxes.length" :locale="locale" />
        <VendorGrid :view="s.view" :selected="selected" :locale="locale" :use-price="usePrice" @select="(uid) => (selected = uid)" />
      </div>
      <BoxDetails v-if="selectedBox" :box="selectedBox" :locale="locale" :use-price="usePrice" />
      <aside v-else-if="s.view.boxes.length" class="panel help">
        <h2>{{ t('help.title', locale) }}</h2>
        <ul>
          <li v-for="k in helpLines" :key="k">{{ t(k, locale) }}</li>
        </ul>
      </aside>
    </main>

    <component :is="DevRecorder" v-if="DevRecorder" :sharing="s.sharing" :get-stream="rt.stream" :subscribe="rt.onEvent" />
    <AppFooter :version="s.dataVersion" :synced-at="s.syncedAt" :resolution="s.resolution" :locale="locale" />
  </div>
</template>

<style>
:root {
  --bg: #0f1115; --panel: #171a21; --text: #e6e8ec; --muted: #9aa1ad; --line: #2a2f3a; --accent: #e3893b;
  --green: #4caf6a; --yellow: #d9b33b; --red: #d9534f; --gray: #6b7280;
  --box: #20242d; --box-line: #6b7280; --band: rgba(227, 137, 59, 0.08);
  color-scheme: dark;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
button, select { font: inherit; background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 6px; cursor: pointer; }
button { padding: 6px 12px; }
select { padding: 4px 8px; }
button.primary { background: var(--accent); border-color: var(--accent); color: #1a1208; font-weight: 600; }
button:disabled { opacity: 0.5; cursor: default; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>

<style scoped>
.page { max-width: 1280px; margin: 0 auto; padding: 16px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.top { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
h1 { margin: 0; font-size: 22px; }
.tagline { margin: 2px 0 0; color: var(--muted); font-size: 14px; max-width: 46ch; }
.controls { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.example {
  display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap;
  padding: 8px 12px 8px 16px; background: color-mix(in srgb, var(--accent) 14%, var(--panel)); border: 1px solid var(--accent);
  border-radius: 8px; font-size: 14px;
}
.problems { margin: 0; padding: 10px 16px 10px 32px; background: #3a1f1f; border: 1px solid var(--red); border-radius: 8px; }
/* grid pelo menos do tamanho do jogo em 1080p (células de 64 px) quando cabe, até 80 px; o painel fica com o resto */
.main { display: grid; grid-template-columns: minmax(0, clamp(578px, 50%, 722px)) minmax(280px, 1fr); gap: 16px; align-items: start; }
.gridcol { min-width: 0; }
.gridcol:has(.bar) :deep(.scroller) { border-top-left-radius: 0; border-top-right-radius: 0; }
.help { color: var(--muted); font-size: 13px; }
.help h2 { font-size: 16px; margin: 0 0 6px; color: var(--text); }
.help ul { margin: 0; padding-left: 18px; display: grid; gap: 4px; }
.help li:first-child { color: var(--text); }
/* janela estreita: uma coluna, com os candidatos presos embaixo. Flex e não grid: no grid o sticky fica preso à
   própria linha e não acompanha a rolagem */
@media (max-width: 760px) {
  .main { display: flex; flex-direction: column; align-items: stretch; }
  .main > .details { position: sticky; bottom: 0; z-index: 2; max-height: 40vh; overflow-y: auto; box-shadow: 0 -6px 16px rgba(0, 0, 0, 0.5); }
  /* o grid encolhe para caber junto com os candidatos */
  .main:has(> .details) :deep(.scroller) { max-height: 55vh; }
}
</style>
