# Preço da caixa para filtrar as pools — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ler o preço bruto no tooltip de cada caixa do vendedor, guardar na caixa e, com o switch "Utilizar preço
para avaliar" ligado, usar só as pools daquele preço para os itens possíveis, com o grid mudando na hora.

**Architecture:** a visão (worker) acha o tooltip junto do cursor e lê os números com modelos de dígito montados
das gravações (como os modelos de rótulo). O controlador grava o preço na caixa sob o cursor e calcula duas listas
de itens por caixa, sem e com preço. A interface escolhe qual mostrar pelo switch: é estado só da página, então
alternar não passa pelo motor.

**Tech Stack:** Vue 3, Vite 8, TypeScript, Vitest; jpeg-js e pngjs nos testes; gravações locais pela skill
`replay-testing`.

**Spec:** `docs/superpowers/specs/2026-11-08-price-filter-design.md`

## Global Constraints

- Switch desligado = comportamento da v0.2.5: rankings, cores e números do replay iguais (`box.ranking` não muda).
- Preço da caixa = preço bruto (o riscado quando há desconto); com dois números no tooltip, o bruto é o maior.
- Preço válido = um dos preços de pool da base e existente numa pool da categoria da caixa em pelo menos um perfil
  em uso (categoria não lida: qualquer categoria). Inválido = como sem preço: sem etiqueta e sem filtro.
- Switch: começa desligado, não é salvo (nada de localStorage).
- Etiqueta: `gross / 1000` + "k" ("6k", "270k", "550k"), no canto superior esquerdo, só com o switch ligado.
- Painel da caixa: preço válido sempre (switch ligado ou não); com desconto, "Preço: 270.000 (o vendedor cobrou
  216.000)".
- Barra acima do grid: switch à esquerda; "preço lido em N de M caixas" à direita (N = caixas com preço válido,
  M = caixas no grid).
- Textos em PT e EN pelo `src/i18n.ts`.
- Caminho das gravações nunca em arquivo do repositório (`<usuário>`); gravações nunca no repositório.
- A varredura do worker continua em ~16 ms p95 (medida no resumo do replay: "leitura por varredura").
- Commit e push só quando o autor pedir (cada push no master publica o Pages).

## Review Focus

- Tooltip atrasado um quadro: o cursor já está na caixa B e o tooltip ainda é da A. Esperado: só grava se o
  retângulo do tooltip estiver colado no cursor (a até uma célula dele). Teste na Task 5.
- Cursor numa caixa cortada, na divisa entre duas caixas ou fora de caixa. Esperado: não grava. Teste na Task 5.
- Tooltip da aba Vender (a Estação de Reciclagem também mostra preço). Esperado: nunca grava (só com a aba
  Comprar). Teste na Task 4.
- O autor troca o mapa depois de o preço ser lido, e o preço não existe no perfil novo. Esperado: sem etiqueta e
  sem filtro, e volta se voltar o mapa. Teste na Task 5.
- Preço válido para a categoria, mas nenhum item daquele som e tamanho nas pools dele (som atribuído errado).
  Esperado: a caixa não fica vazia; vale como sem preço. Teste na Task 5.

---

### Task 1: Preços da base e pool por preço

**Files:**
- Modify: `src/engine/data/dataset.ts`
- Test: `src/engine/data/dataset.test.ts`

**Interfaces:**
- Produces: `Dataset.poolPrices: ReadonlySet<number>` (os preços distintos das pools: 19 na base 1.0.0.151.17, de
  6.000 a 550.000) e `Dataset.hasPoolAt(profileIds: number[], typeId: number | null, price: number): boolean`.

- [ ] **Step 1: testes que falham** — com `public/data/merchant.json`:
  `expect(ds.poolPrices.size).toBe(19)`, `expect([...ds.poolPrices].every((p) => p % 1000 === 0)).toBe(true)`;
  `hasPoolAt([5], typeId('Uncommon Mystery Cargo'), 270000) === true`; `hasPoolAt([5], typeId('Uncommon Mystery
  Cargo'), 216000) === false`; `hasPoolAt([5], typeId('Mystery Cargo'), 350000) === false`;
  `hasPoolAt([1, 5], null, 350000) === true`.
- [ ] **Step 2:** `npx vitest run src/engine/data/dataset.test.ts` — falha (propriedades não existem).
- [ ] **Step 3:** implementar no construtor (`poolPrices`) e como método (`hasPoolAt` sobre `poolsFor`).
- [ ] **Step 4:** o mesmo comando passa.
- [ ] **Step 5:** commit `feat(data): pool prices and pool lookup by price`.

### Task 2: Leitor do preço no tooltip

**Files:**
- Create: `src/engine/vision/price-reader.ts`
- Test: `src/engine/vision/price-reader.test.ts`

**Interfaces:**
- Consumes: `Gray` (`vision/image`), `Rect` = `[x0, y0, x1, y1]` em px da tela (o que `findOverlays` devolve).
- Produces:
  - `type DigitModels = { version: 1; textLevel: number; glyphW: number; glyphH: number; minScore: number; margin: number; digits: { digit: number; mask: string }[] }`
    (máscara média base64 de `glyphW x glyphH` bytes 0–255, como `LabelModel.mask`).
  - `type PriceReading = { gross: number; charged: number | null }`.
  - `function priceGlyphs(gray: Gray, rect: Rect, pitch: number, textLevel: number): Float32Array[][]` — as linhas
    de texto do tooltip, da segunda em diante, cada uma como a lista de números achados nela, e cada número como
    a lista das máscaras dos seus dígitos (já sem separador e sem riscado). Usada pelo leitor e pelo montador.
  - `function buildDigitModels(samples: { digit: number; mask: Float32Array }[], opts: { textLevel: number; minScore: number; margin: number }): DigitModels`.
  - `function readPrice(gray: Gray, rect: Rect, pitch: number, models: DigitModels): PriceReading | null`.

Como ler (o que os testes não fixam):
1. Linhas de texto: dentro do retângulo, linhas da imagem com pelo menos 2 px de cinza ≥ `textLevel` (110);
   uma linha de texto é uma sequência dessas. A primeira é o nome da categoria e fica de fora; o preço é a primeira
   das seguintes que vira número (a última é "F Adicionar ao Carrinho" / "F Add to Cart" e não vira).
2. Riscado: numa linha de texto, as linhas da imagem em que mais de 90% das colunas de um trecho contínuo de texto
   estão acesas são o traço do riscado; zere essas linhas antes de separar os dígitos (o mesmo vale na montagem,
   então os modelos aprendem o dígito riscado já limpo).
3. Blocos: colunas com algum pixel aceso; sequências de colunas são glifos. Vão maior que `0,35 ×` a altura da
   linha separa números. Glifo com altura menor que 40% da altura da linha é o separador de milhar (ponto ou
   vírgula) e sai. O ícone da moeda é o primeiro bloco e sai por não virar número.
4. Cada glifo é reamostrado (média de área) para `glyphW x glyphH` (sugestão: 10 x 16) e binarizado; nota =
   correlação normalizada com cada dígito, como `label-reader`. Aceita o melhor com nota ≥ `minScore` e folga ≥
   `margin` sobre o segundo; um glifo recusado invalida o número.
5. `gross` = o maior número lido; `charged` = o outro, se houver dois e for menor; com um só número, `charged` =
   null. Nenhum número: null.

- [ ] **Step 1: testes que falham**, com um tooltip sintético desenhado por um ajudante do teste (fundo ~3, texto
  ~200, dígitos de uma fonte de mentira em blocos, como os glifos de `label-reader.test.ts`; modelos montados com
  `buildDigitModels` a partir dos próprios glifos):
  - `readPrice(...)` de "216.000" e "270.000" riscado → `{ gross: 270000, charged: 216000 }`;
  - de "24.000" sozinho → `{ gross: 24000, charged: null }`;
  - com vírgula no lugar do ponto ("24,000") → o mesmo;
  - em `pitch` 43 e 85 (tooltip reescalado) → o mesmo;
  - um dígito trocado por um borrão → `null`;
  - retângulo sem a linha de preço (só o nome) → `null`.
- [ ] **Step 2:** `npx vitest run src/engine/vision/price-reader.test.ts` — falha (módulo não existe).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando passa.
- [ ] **Step 5:** commit `feat(vision): read the price in the vendor tooltip`.

### Task 3: Modelos de dígito das gravações

**Files:**
- Create: `src/engine/price-models.build.test.ts` (montador, roda só com `ABI_PRICE_BUILD`)
- Create: `.claude/skills/replay-testing/scripts/build-digits.sh`
- Modify: `src/engine/frames.probe.test.ts` (modo `prices`), `.claude/skills/replay-testing/scripts/probe.sh`,
  `.claude/skills/replay-testing/SKILL.md`, `.claude/skills/replay-testing/recordings.md`
- Create (fora do repositório): `<gravação>/prices-truth.json` em 2026-11-07-114326, 2026-11-08-155416 e numa
  gravação em inglês com tooltip
- Create: `public/data/labels/digits.json`

**Interfaces:**
- Consumes: `priceGlyphs`, `buildDigitModels`, `readPrice` (Task 2); `scanVendor` e `findOverlays` (pelo scan).
- Produces: `public/data/labels/digits.json` no formato `DigitModels`; `prices-truth.json` =
  `{ "language": "pt" | "en", "frames": [{ "frame": "<ms>", "gross": 270000, "charged": 216000 | null }] }`
  (quadros com um tooltip só).

- [ ] **Step 1:** achar os quadros com tooltip: modo `prices` do probe (`ABI_PROBE_MODE=prices`) lista, a cada
  `ABI_PROBE_STEP` ms, os quadros com retângulo de tooltip e o que `readPrice` lê quando `digits.json` existe
  (senão, só o retângulo). `probe.sh <gravação> prices [de] [até] [passo]`.
- [ ] **Step 2:** conferir a olho (`frame.sh ... zoom:`) e escrever `prices-truth.json` com pelo menos 6 quadros por
  gravação, com e sem desconto, e quadros de preços diferentes (todos os dígitos 0–9 precisam aparecer no conjunto).
- [ ] **Step 3:** montador: para cada quadro do gabarito, `priceGlyphs` no tooltip, casar os glifos com os dígitos
  de `gross` e `charged` em ordem (pular o quadro se a contagem não bater) e `buildDigitModels`; gravar
  `ABI_PRICE_OUT` e listar amostras por dígito. `build-digits.sh` chama o montador com as gravações que têm
  `prices-truth.json` (nota mínima e folga iniciais: 0,7 e 0,1; ajustar pelo Step 4).
- [ ] **Step 4:** verificação nos dados reais: deixar uma gravação fora da montagem e rodar o probe `prices` nela;
  todas as leituras do gabarito dela certas, e nenhuma leitura fora de `ds.poolPrices` nas outras dezenas de
  tooltips da gravação. Anotar os números no `recordings.md` da skill.
- [ ] **Step 5:** commit `feat(vision): digit models from the recordings (pt and en tooltips)` (sem os
  `prices-truth.json`, que ficam nas pastas das gravações).

### Task 4: Preço no quadro (pipeline, worker e página)

**Files:**
- Modify: `src/engine/pipeline.ts`, `src/live/protocol.ts`, `src/live/vision.worker.ts`, `src/live/runtime.ts`,
  `src/live/label-data.ts` (carregar `data/labels/digits.json`, opcional)
- Test: `src/engine/pipeline.test.ts`, `src/live/label-data.test.ts`

**Interfaces:**
- Consumes: `readPrice`, `DigitModels` (Task 2); `findOverlays` já vem em `GridScan.overlays`.
- Produces:
  - `FrameResult.price?: { x: number; y: number; gross: number; charged: number | null }` — `x, y` é o cursor
    do quadro; só com varredura, aba `purchase`, cursor achado, modelos de dígito e um tooltip a até uma célula do
    cursor (o mais perto; ver Review Focus).
  - `new FramePipeline(models: LabelModels | null = null, digits: DigitModels | null = null)`.
  - `VisionIn` ganha `{ type: 'digits'; digits: DigitModels }`, enviado antes dos quadros, como `models`.
  - `loadDigitModels(fetchFn?): Promise<DigitModels | null>` em `label-data.ts`; arquivo ausente ou inválido = null
    (a página segue sem ler preço).

- [ ] **Step 1: testes que falham:** um quadro sintético com tooltip colado no cursor e aba Comprar → `price`
  presente com o valor; o mesmo com aba `sell` → sem `price`; tooltip a duas células do cursor → sem `price`; sem
  modelos de dígito → sem `price`. `loadDigitModels` com JSON válido, 404 e versão desconhecida.
- [ ] **Step 2:** rodar os testes — falham.
- [ ] **Step 3:** implementar; no runtime, carregar junto com os modelos de rótulo e mandar ao worker.
- [ ] **Step 4:** os testes passam; `npx tsc --noEmit`.
- [ ] **Step 5:** commit `feat(live): read the tooltip price in the vision worker`.

### Task 5: Preço na caixa e duas listas de itens

**Files:**
- Modify: `src/engine/session.ts` (`TrackedBox`), `src/engine/controller.ts`, `src/engine/view.ts`
- Test: `src/engine/controller.price.test.ts` (novo), `src/engine/session.test.ts`

**Interfaces:**
- Consumes: `FrameResult.price` (Task 4), `Dataset.hasPoolAt` (Task 1), `rank` (`candidates.ts`, já aceita `price`).
- Produces:
  - `TrackedBox.price: PriceReading | null` (opção no `init`; `takeDataFrom` copia como `revealedItem`: a caixa que
    se moveu leva o preço; caixa nova no lugar nasce sem).
  - `TrackedBox.pricedRanking: Ranking | null`.
  - `BoxView.price: { gross: number; charged: number | null } | null` (só preço válido) e
    `BoxView.pricedCandidates: CandidateView[] | null` (null sem preço válido ou com lista vazia).
  - `Controller.onFrame(r): PriceAssigned | null`, com `type PriceAssigned = { box: { col; row; w; h; label }; gross; charged }`
    (para o evento da gravação na Task 8).

Regras: grava `box.price` quando o scan foi aplicado, `r.price` existe e `session.boxAtScreen(r.price.x,
r.price.y)` é uma caixa inteira (não cortada); leitura nova substitui. `rerank` calcula `pricedRanking` com
`rank(..., gross, ...)` só se `hasPoolAt(profiles, typeId, gross)`; ranking vazio vira null. `setProfile` refaz
os dois rankings (já chama `rerankPicked`). `ranking` continua idêntico ao de hoje.

- [ ] **Step 1: testes que falham** (base `public/data/merchant.json`, perfil 5 = Aeroporto Proibido, Uncommon
  Mystery Cargo 2x2 com o som 2, `Item_Container_Big_Metal_Up`: Oil Drum, Propane Tank e High Energy Fuel):
  - pegada + preço 350.000 → `candidates` = Oil Drum/High Energy Fuel/Propane Tank (como hoje) e
    `pricedCandidates` = só High Energy Fuel, 100%;
  - preço 216.000 (o cobrado, sem pool) → `price` null, `pricedCandidates` null;
  - preço lido com o cursor numa caixa cortada ou fora de caixa → nada gravado;
  - preço de um tooltip a mais de uma célula do cursor nunca chega aqui (Task 4); aqui: `r.price` com o cursor
    sobre a caixa B grava na B, não na A;
  - trocar o perfil para um sem pool a 350.000 → `price` null; voltar → volta;
  - preço válido, mas sem item daquele som nas pools daquele preço → `pricedCandidates` null;
  - caixa que se move na reorganização leva o preço; caixa nova no lugar não tem;
  - sem `r.price`, `view()` igual ao de antes da mudança (comparar com um controlador sem preço).
- [ ] **Step 2:** `npx vitest run src/engine/controller.price.test.ts src/engine/session.test.ts` — falha.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** os testes passam, e `npx vitest run src/engine` inteiro.
- [ ] **Step 5:** commit `feat(engine): price per box and a second ranking with the price filter`.

### Task 6: Switch, etiqueta e painel

**Files:**
- Modify: `src/view/format.ts`, `src/components/VendorGrid.vue`, `src/components/BoxDetails.vue`, `src/App.vue`,
  `src/i18n.ts`
- Create: `src/components/PriceBar.vue`
- Test: `src/view/format.test.ts`

**Interfaces:**
- Consumes: `BoxView.price`, `BoxView.pricedCandidates` (Task 5).
- Produces:
  - `boxDisplay(b: BoxView, usePrice = false): BoxDisplay`; `BoxDisplay.priceTag: string | null`.
  - `priceTag(gross: number): string` ("270k").
  - `PriceBar.vue`: props `modelValue: boolean`, `priced: number`, `total: number`, `locale`; emite
    `update:modelValue`.
  - `VendorGrid` ganha a prop `usePrice: boolean`; `BoxDetails` mostra a linha de preço.
  - i18n: `price.use` ("Utilizar preço para avaliar" / "Use price to rank"), `price.count` ("preço lido em {n} de
    {m} caixas" / "price read on {n} of {m} boxes"), `panel.price` ("Preço" / "Price"), `panel.charged` ("o vendedor
    cobrou {v}" / "the vendor charged {v}"), `help.price` (uma linha na ajuda).

- [ ] **Step 1: testes que falham** em `format.test.ts`: com `usePrice` false, `boxDisplay` igual ao de hoje
  (mesmo objeto, `priceTag` null); com true e `pricedCandidates`, usa essa lista (High Energy Fuel, `icon`
  presente, cor dourada) e `priceTag` "350k"; com true e sem preço, igual ao desligado; `priceTag(6000)` "6k".
- [ ] **Step 2:** `npx vitest run src/view/format.test.ts` — falha.
- [ ] **Step 3:** implementar o `format.ts`; depois a barra (acima do `VendorGrid`, dentro da coluna do grid, como
  na tela "switch-placement" opção B), a etiqueta no `VendorGrid` (canto superior esquerdo; nas caixas de uma linha
  o selo "+N" continua no canto superior direito) e a linha do painel. `usePrice` é um `ref(false)` no `App.vue`;
  a barra só aparece com caixas no grid.
- [ ] **Step 4:** os testes passam; `npx tsc --noEmit`; olhar na página do servidor de dev
  (`http://127.0.0.1:5173/`) pelo `?preview` depois da Task 7.
- [ ] **Step 5:** commit `feat(ui): "use price to rank" switch, price tag and price in the box panel`.

### Task 7: Exemplo com preço

**Files:**
- Modify: `src/example/example.ts`
- Test: `src/example/example.test.ts`

**Interfaces:**
- Consumes: `FrameResult.price` e `Controller.onFrame` (Tasks 4–5).
- Produces: `exampleView(ds)` com caixas de preço: pelo menos uma que muda ao ligar o switch e uma pega sem preço.

O exemplo usa o estoque da 220143 com o perfil automático. Escolher na base uma caixa do estoque (ou trocar uma,
como já se fez com o Skyhook) em que um preço de pool reduza os itens; se nenhuma servir, trocar uma caixa pela
Uncommon Mystery Cargo 2x2 com o som do High Energy Fuel a 350.000 e anotar no comentário do `STOCK`.

- [ ] **Step 1: teste que falha:** em `exampleView(ds)`, ao menos uma caixa com `pricedCandidates` diferente de
  `candidates`, e ao menos uma caixa pega com `price` null.
- [ ] **Step 2:** rodar — falha.
- [ ] **Step 3:** dar preço às caixas no `example.ts` (um `FrameResult.price` com o cursor sobre cada uma).
- [ ] **Step 4:** passa; conferir no navegador (`?preview`): ligar e desligar o switch muda a caixa na hora.
- [ ] **Step 5:** commit `feat(example): boxes with price in the example`.

### Task 8: Replay, gravação e skill

**Files:**
- Modify: `src/engine/replay.test.ts`, `src/live/live-events.test.ts`, `.claude/skills/replay-testing/scripts/summarize.mjs`,
  `.claude/skills/replay-testing/scripts/env.sh` (modelos de dígito), `src/live/live-events.ts`, `src/live/runtime.ts`,
  `.claude/skills/replay-testing/SKILL.md`

**Interfaces:**
- Consumes: `PriceAssigned` (Task 5), `loadDigitModels`/`digits.json` (Tasks 3–4).
- Produces:
  - linha do resumo do replay: `preços: N gravados em M caixas, K fora das pools, de T tooltips lidos` (K conta
    leituras descartadas por `hasPoolAt`);
  - `summarize.mjs` lê a linha e compara com a rodada base;
  - `LiveEvent` `{ type: 'price'; t; box: BoxInfo; gross; charged }`, emitido no runtime com o retorno de
    `onFrame` (vai para o `events.jsonl` pelo gravador de dev).

- [ ] **Step 1:** replay com digits: `FramePipeline` recebe `ABI_DIGIT_MODELS` (padrão
  `public/data/labels/digits.json`); a linha nova sai no resumo.
- [ ] **Step 2:** `bash .claude/skills/replay-testing/scripts/replay.sh --base <rodada da v0.2.5> all
  2026-11-03-200938 2026-11-07-214528 2026-11-08-155416` em segundo plano. Esperado: atribuição e categorias
  `[igual]` em todas; nas gravações com tooltip, K = 0 ou explicado olhando o quadro; "leitura por varredura" com
  p95 perto dos ~16 ms da v0.2.5 (a leitura de preço só roda em quadro com tooltip).
- [ ] **Step 3:** evento `price` no runtime e no tipo `LiveEvent`, com teste do formato em
  `src/live/live-events.test.ts`.
- [ ] **Step 4:** SKILL.md: como ler a linha de preços; `recordings.md`: quais gravações têm `prices-truth.json`.
- [ ] **Step 5:** commit `chore: price reads in the replay summary and in the recording events`.

### Task 9: Documentação e verificação final

**Files:**
- Modify: `README.md`, `docs/superpowers/next-steps.md`, `package.json` (versão só quando o autor pedir a publicação)

- [ ] **Step 1:** README: o switch e o que ele faz, numa linha nas funcionalidades; tirar "O preço do tooltip
  ainda não entra na conta" das limitações. next-steps: item da v0.3 marcado com os números da Task 3 e da Task 8.
- [ ] **Step 2:** `npx vitest run` inteiro (os dois testes de tempo podem falhar com replays rodando: rodar sozinhos),
  `npx tsc --noEmit`, `npm run build` (o `check-dist` confere que o gravador não vai para produção).
- [ ] **Step 3:** commit `docs: price filter in the README and the roadmap`.
