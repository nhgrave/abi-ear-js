# Preço da caixa para filtrar as pools (v0.3)

## Por quê

Cada caixa do vendedor sai de uma pool, e a pool tem preço. Em 38 das 84 combinações de perfil e categoria da base há
mais de um preço, com itens e raridades bem diferentes. Hoje a página mistura todas as pools da categoria pelo peso.
Exemplo do Aeroporto Proibido: uma Carga Misteriosa Incomum 2x2 com um certo som mostra Oil Drum 59%, High Energy
Fuel 21% e Propane Tank 20%. Se o tooltip disser 350.000, só pode ser High Energy Fuel.

O jogo mostra o preço no tooltip, quando o mouse para sobre a caixa. Ler esse preço e usar só as pools daquele
preço deixa a resposta mais certa, sem o jogador precisar pegar mais caixas.

## O que o autor decidiu

**A caixa é um objeto com tamanho, som, categoria e preço.** O tamanho e o som definem as pools possíveis. A
categoria e o preço, quando conhecidos, reduzem essas pools. O preço é mais um campo da caixa da sessão, ao lado do
que já existe (tamanho, sons das pegadas, votos de categoria, item revelado).

**Leitura do preço**
- Sempre que o tooltip aparece sobre uma caixa (mouse parado em cima), a página lê o preço e grava na caixa. Vale
  antes de a caixa ter sido arrastada e depois também. Uma leitura nova da mesma caixa substitui a anterior.
- Com desconto, vale o **preço bruto**, o riscado. Exemplo da gravação 2026-11-08-155416: o tooltip mostra
  "216.000" e "270.000" riscado; o preço da caixa é 270.000, que é o preço de uma pool da Carga Misteriosa Incomum.
  O desconto é de 20% nesse caso; o preço cobrado não bate com nenhuma pool.
- Se o mouse passou rápido demais e o tooltip não foi lido, a caixa fica sem preço. Nela o filtro de preço não
  vale: mostra os itens de todas as pools da categoria, como hoje.
- A página lê e guarda o preço **mesmo com o switch desligado**. Ao ligar, as caixas já vistas são filtradas na
  hora.
- Um preço lido que não bate com nenhuma pool daquela caixa (perfis em uso e categoria lida) é tratado como sem
  preço: sem etiqueta e sem filtro.
- Quando outra caixa toma o lugar de uma (o estoque muda depois de uma compra), o preço da antiga não passa para a
  nova.

**Switch "Utilizar preço para avaliar"** (em inglês, "Use price to rank" ou parecido; segue o idioma da página)
- Fica numa barra logo acima do grid, à esquerda. À direita da barra: "preço lido em N de M caixas".
- Sempre começa desligado. Não é salvo: ao abrir a página, está desligado.
- Desligado: o grid fica exatamente como hoje, sem etiqueta de preço.
- Ligado: as caixas com preço lido (e válido) ganham uma etiqueta no canto superior esquerdo com o preço bruto
  abreviado ("350k", "70k", "6k"). Nessas caixas, os itens possíveis vêm só das pools daquele preço. Caixas sem
  preço ficam sem etiqueta e com todas as pools.
- Ligar e desligar muda porcentagens, cores (raridade, corte diagonal) e imagem do grid na hora, pela reatividade.
  Não espera um quadro novo nem uma pegada nova.
- Mockups aprovados: barra acima do grid (opção B da tela "switch-placement"), etiqueta só com o switch ligado
  (opção B da tela "price-on-box", também com caixas 1x1).

**Painel da caixa** (ao clicar): mostra o preço lido, com o switch ligado ou desligado. Com desconto, os dois
valores: "Preço: 270.000 (o vendedor cobrou 216.000)". Sem leitura: não mostra a linha, ou "Preço: não lido".

**Página de exemplo** ("Ver exemplo" e `?preview`, `src/example/example.ts`): mostra a barra com o switch e
algumas caixas com preço, para o usuário novo ligar e ver o grid mudar. Pelo menos uma caixa precisa mudar de
verdade ao ligar (como a Carga Misteriosa Incomum 2x2 a 350.000, que vira High Energy Fuel), e pelo menos uma fica
sem preço, para mostrar que ela não é filtrada.

## Decisões minhas (o autor pode revisar)

- **"Todos os mapas" ou mais de um perfil em uso:** o preço vale se existir numa pool da categoria em pelo menos um
  dos perfis. Cada perfil sem pool naquele preço usa todas as suas pools, como `profilePriors` já faz.
- **Caixa sem categoria lida:** o preço filtra entre as pools de todas as categorias com aquele preço.
- **Caixa com item revelado:** o item já é certo; o preço não muda nada, mas a etiqueta aparece igual.
- **Etiqueta:** a base tem 19 preços de pool, de 6.000 a 550.000, todos múltiplos de 1.000. A etiqueta é o valor
  dividido por mil seguido de "k" ("6k", "270k", "550k"). Uma leitura que não seja um desses 19 valores já pode ser
  descartada antes de olhar as pools.
- **Reabrir o vendedor:** o preço fica com a caixa na sessão, como os outros dados.
- **Gravação (só no modo dev):** cada preço gravado numa caixa entra no `events.jsonl`, para comparar o ao vivo com o
  replay.

## Fora do escopo

- Usar a cor da qualidade revelada (dourado, roxo) para filtrar a raridade. É outra pendência do roadmap.
- Ler a categoria pelo nome que aparece no tooltip.
- Mostrar itens possíveis em caixas ainda não pegas: elas continuam mostrando só a categoria, como hoje. O preço
  entra no ranking quando a caixa tiver pegada (som) ou item revelado.
- Salvar o switch entre visitas da página.

## O que não pode acontecer

- Com o switch desligado, nada muda em relação à v0.2.5: mesmos rankings, mesmas cores, mesmo replay.
- Uma leitura errada de preço não pode esvaziar a lista de uma caixa: preço sem pool é ignorado.
- O preço de uma caixa não pode ir para a vizinha (tooltip lido com a caixa errada).
- A leitura não pode deixar o worker de visão lento: hoje a varredura fica em ~16 ms (p95) por quadro.

## O que já existe

- `rank(ds, profileIds, typeId, price, hits, size)` e `priors(...)` em `src/engine/candidates.ts` já filtram por
  preço, e um perfil sem pool naquele preço volta para todas as pools da categoria (`profilePriors`). O
  `Controller.rerank` passa `null` hoje (`src/engine/controller.ts`).
- `findOverlays` (`src/engine/vision/grid.ts`) já acha o retângulo do tooltip sobre o grid; as células sob ele ficam
  incertas. O cursor é detectado em `src/engine/vision/cursor.ts`.
- Os rótulos são lidos por máscaras binárias e correlação (`src/engine/vision/label-reader.ts`), com modelos montados
  a partir das gravações (`label-models.build.test.ts`, skill `replay-testing`, script `build-labels.sh`).
- A sessão (`src/engine/session.ts`, `TrackedBox`) guarda os dados por caixa e já passa dados de uma caixa para
  outra na reorganização do estoque (`takeDataFrom`).

## Como testar

- Gravações com tooltip de preço: 2026-11-07-114326 (Vale, "24.000" e "30.000" riscado) e 2026-11-08-155416
  (Aeroporto Proibido, "216.000" e "270.000" riscado, e preços sem desconto). As duas com o jogo em português
  (milhar com ponto). As gravações em inglês também têm tooltips (fixtures `live_hover`, `live_tooltip_*`); conferir
  o separador de milhar nelas.
- Gabarito: preço conferido a olho em alguns quadros de cada gravação (com e sem desconto).
- Conferência automática no replay: cada preço lido deve existir numa pool da categoria da caixa nos perfis da
  gravação. Uma linha nova no resumo do replay, por exemplo "preços lidos: N em M caixas, K sem pool".
- O replay com o switch desligado tem que dar os mesmos números da rodada da v0.2.5.

## Deixado para quem implementa

- Como ler os dígitos: modelos de dígito montados das gravações, como os de rótulo, ou outra forma. O número só tem
  dígitos e separador de milhar; todos os preços de pool são múltiplos de 1.000.
- Como achar o preço bruto: quando o tooltip tem dois números, o bruto é o maior (o riscado). Também dá para usar o
  traço do riscado ou a cor mais apagada.
- Como saber de qual caixa é o tooltip: o tooltip nasce junto do cursor; a caixa é a que está sob o cursor no
  quadro. Se o cursor estiver numa divisa ou fora de uma caixa, não grava.
- Quantas leituras iguais exigir antes de gravar (uma só, ou duas seguidas para evitar um quadro borrado).
- Onde mora o estado do switch (runtime ou controlador) e como o rerank de todas as caixas é disparado ao alternar.
- Texto exato da barra, do switch e da linha do painel, em PT e EN.
