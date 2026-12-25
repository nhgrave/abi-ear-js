# abi-ear-js: próximos passos

Atualizado em 29/11/2026, na publicação da v0.3 (preço do tooltip, áudio com ruído; site
https://nhgrave.github.io/abi-ear-js/). Lista viva: risque o que for feito e acrescente o que surgir.

Só a versão web segue: o app desktop (abi-ear) não recebe mais manutenção (decisão de 06/11), e as gravações são
feitas sem ele aberto.

## 1. Testes de campo do autor (v0.2 publicada)

- [ ] Abrir o site e conferir: seletor com "Automático (pelos rótulos)" como padrão, linha "Categoria" no painel da
  caixa, nenhum erro ao carregar. (Não deu para abrir a página no navegador a partir do WSL.)
- [ ] Uma visita completa ao vendedor com o jogo em inglês: categoria de cada caixa, mapa escolhido sozinho, itens.
- [ ] Compartilhando só a janela do jogo: o som do Discord fica de fora? Os indicadores Vendedor e Cursor ficam verdes?
- [ ] Trocar o mapa à mão, recarregar e ver a escolha mantida.

## 2. Gravação num vendedor de Northridge / TV Station / Airport

Para validar os modelos que saíram de uma só gravação (2026-11-02-185459) e criar os que faltam.

- Saíram de uma só gravação: Computer Parts, Electronics, Instruments, Military Items, Collectibles, Uncommon
  Collectibles, Rare Mystery Cargo, Uncommon Mystery Cargo de largura 1.
- Sem modelo nenhum: Medical Supplies, Rare Medical Supplies, Rare Collectibles, Uncommon Military Items.
- Larguras sem modelo: Uncommon Mystery Cargo de 3 de largura, e outras que aparecerem (Collectibles de 2, Rare Mystery
  Cargo de 1...). Rare Mystery Cargo de 3 de largura: feito com a 2026-11-14-002830 (inglês).
- Como: gravar só com a página (sem o app desktop), pegar caixas de várias categorias, depois reconstruir os modelos
  com todas as gravações e rodar o replay deixando cada gravação de fora (comandos no README, seção
  Desenvolvimento, e no adendo da spec `specs/2026-11-02-v0.2-labels-design.md`). Critério: zero categorias erradas.
- [x] Gabarito sem o app desktop: `labels-truth.json` na pasta da gravação, com as caixas de alguns quadros
  conferidas a olho (nome da categoria em inglês). O construtor de modelos lê de lá (v0.2.4, gravação 114326).
- Atualizar o README ("Limitações da v0.2") com a lista real de categorias sem modelo.

## 3. v0.2.1 (publicada em 03/11)

Gravação na página só em modo local (Chrome), com `events.jsonl` do que a página fez ao vivo; grid só com a aba
Purchase ativa; caixa lida errada no arrasto ou sob tooltip volta com a categoria; itens do vendedor não giram.

## 4. Pendências pequenas da revisão da v0.2

- [x] Se `data/labels/en.json` não carregar, a página inteira falha ("problem.load"); deveria seguir como a v0.1
  (sem leitura). Conferir também o `version` do arquivo. (`src/live/label-data.ts`: arquivo ausente, inválido ou de
  outra versão vira "sem modelos", com aviso no console.)
- [ ] Contestação de categoria: leituras contrárias isoladas e distantes no tempo ainda somam para trocar a caixa
  (`controller.ts`, `vote`); deveriam ser seguidas de verdade.
- [ ] Uma caixa trocada por engano (`session.replaceBox`) não volta, e o painel aberto dela fecha.
- [ ] `src/engine/labels.ts` (`normalizeLabel`, `sequenceRatio`) não é usado em produção: serve se um dia vier o OCR
  (forma A). Decidir se fica.
- [ ] O replay estrito com modelos (`ABI_REPLAY_STRICT` + `ABI_LABEL_MODELS`) exige zero categorias erradas e o
  critério de atribuição da v0.1; só a 160053 é gravação de visita normal.
- [ ] Um `Int32Array` novo por caixa a cada varredura no leitor (lixo para o coletor, dentro do orçamento).
- [x] Se a aba Sell do vendedor aparecer na mesma posição do grid do vendedor, ela é aceita como vendedor (como na
  v0.1). (v0.2.1: `vision/vendor-tab.ts`, só a aba Purchase ativa vale.)

## 5. Calibração e backlog

- v0.2.2 (publicada em 2026-11-06), medido no replay das 5 gravações com log do app (232 pegadas com
  categoria): pegadas na caixa do app 174 → 184, sem caixa 15 → 4, categoria certa 203 → 230, errada 1 → 0.
  - [x] Compra entre caixas do mesmo tamanho: o alinhamento usa os rótulos lidos no quadro (só como dica).
  - [x] Caixa levantada (célula vermelha lida como caixa menor dentro dela) e caixas juntadas sob o tooltip: viram
    células incertas e a caixa guardada fica (`session.withoutSuspects`); a forma que dura 8 s passa a valer.
  - [x] Modelos de rótulo refeitos com a 220143 (Medical Supplies, Uncommon Military Items, Military Items de 1 e
    Uncommon Mystery Cargo de 3 de largura), conferidos na 200938, que não entrou na construção.
  - [x] Caixa lida maior sob um tooltip que passa por cima de células vazias (gravação 114326: 2x2 na beira direita lida
    como 3x2): numa leitura com células incertas ou tooltip, vira suspeita como a caixa levantada (v0.2.4).
  - [x] Caixas fantasma em células vazias (gravação 160851): o painel do vendedor é transparente e o personagem, por
    trás, deixa textura nas células vazias, lidas como caixas a descobrir. A varredura agora exige rótulo claro no alto
    da caixa (`hasLabelText`); seis quadros de referência do Python tinham caixas assim, todas em áreas vazias (v0.2.4).
  - [x] A caixa crescida sobre células vazias também fica suspeita numa leitura limpa quando há texto claro abaixo do
    rótulo (`lit`: o tooltip não achado por cima). Caixas reveladas também acendem, mas só contam se crescerem (v0.2.4).
  - [x] Caixa que passa da beira da tela some quando a parte visível fica vazia (gravação 192442: depois da compra, o
    vendedor levou a caixa de baixo para o lugar da comprada e a antiga ficava no grid) (v0.2.4).
  - [x] Clique na metade cortada da caixa na beira de baixo (ou de cima) da grade: a linha cortada conta como da caixa
    cortada naquela coluna (gravação 2026-11-07-214528, Arsenal: 6 pegadas seguidas ficavam sem caixa) (v0.2.4).
  - [x] Dica "R Girar" do arrasto: texto claro fora da primeira linha do rótulo deixa as células incertas, em vez de
    virar caixa ou de sumir com as caixas de baixo (v0.2.4).
  - [ ] Caixa fantasma quando o canto do quadro da dica "R Girar" cai no alto de uma célula vermelha do arrasto
    (gravação 192442, 19:26:38: virou uma 1x1 sem categoria que ficou no grid). Estreitar a busca do rótulo para o
    começo da linha resolve, mas derruba caixas de rótulo cortado no topo em dois quadros de referência.
  - [x] O tooltip com a seta do cursor sobre a cantoneira de cima não é achado (`findOverlays`): o contorno da seta
    corta a cantoneira. Juntar as falhas da máscara inteira cria cantos falsos no texto; precisa de outra regra.
    Feito em 24/12: sem o canto de cima à esquerda, o retângulo sai dos outros três alinhados (os mais perto
    primeiro). Na 2026-11-14-015044, de 3 para 11 tooltips achados em 4 s.
  - "Sem som" no replay (38 pegadas do app): nas gravações do protótipo (02/11) o relógio do áudio tem desvio de
    ~550 ms em relação ao log do app, e há pegadas registradas duas vezes; na 220143 (gravador novo) são 0. Não é
    falha do ouvido.
  - Janela da atribuição (`attribution.WINDOW_MS`, 150–400 ms antes do som) testada no replay com
    `ABI_REPLAY_WINDOW`: 50–300 ms concorda mais com o app nas gravações do protótipo (191 contra 184), mas piora na
    220143, a única com relógio confiável (35 contra 37, 1 errada). Fica a atual; reavaliar só com gravações novas.
  - Grid: varredura de 30,5 para 21,3 ms por quadro (mesmo resultado).
  - [x] Worker de visão lê só a metade direita da tela: cópia do quadro de 12 para 6,7 ms.
  - [x] Imagem do item só com um candidato; candidatos de raridades diferentes deixam a caixa cortada na diagonal
    (maior raridade em cima à esquerda, menor embaixo à direita).
  - [x] Exemplo em produção: botão "Ver exemplo" e link `?preview` (vendedor da 220143 com pegadas de mentira).
  - Itens raros com o mesmo som, tamanho e categoria de um comum só aparecem como chance pequena. O preço não
    separa esses: Gungnir, Metal Heart, EEG, Phaethon's Clock e Real Matrix estão todos no pool de 70.000 da Mystery
    Cargo.

- Atribuição no pega e devolve rápido: na gravação 185459 ainda saem 6 caixas erradas (critério da v0.1).
- [x] Área vermelha da caixa levantada (quando o jogador pega) como confirmação da pegada: um som entre 0,5 e 0,7
  vira pegada se a caixa sob o cursor piscar vermelha perto dele e não estiver vermelha o tempo todo
  (`vision/lifted.ts`, `Controller.confirmLifted`). O vermelho aparece de 0 a 290 ms antes do instante do som, por
  ~100 ms quando a caixa é pega e devolvida rápido (a 10 quadros por segundo, cerca de metade dos lampejos cai entre
  dois quadros analisados).
- [x] Ruído contínuo no áudio (gravações 2026-11-13-202426 e 204232): um chiado em 3,5–5,2 kHz, ~15 dB acima do fundo
  das outras gravações, deixava os sons de pegar em ~0,75 (eram ~0,93) e 34 pegadas reais abaixo do limite. A escuta
  agora pesa cada faixa de 100 Hz pelo piso de ruído dos últimos 10 s (`audio/noise.ts`, pré-branqueamento); sem
  chiado, as notas não mudam. Origem do chiado ainda não identificada.
- Chuva no mapa (gravação 2026-11-13-213119, o autor confirmou que é chuva e que o jogo não deixa baixar): o ruído
  cobre toda a banda de 1,2–8 kHz, 9 a 16 dB acima do fundo normal, então o pré-branqueamento quase não ajuda. Só
  chuva, nenhum trecho sem pegada passou de 0,45. No replay, das 24 caixas que o autor levantou, 20 ficavam sem pegada
  só com o pré-branqueamento e 8 com a confirmação pela caixa levantada a partir de 0,5 (ao vivo, com 0,55, ~15 de 24
  tiveram pegada). Testado e descartado: subtração espectral (Wiener) antes da NCC baixa as notas (o ruído fica na
  fase); nota compensada pela energia do ruído na janela leva trechos só de chuva a ~0,72.
  - [ ] As 8 caixas que sobram: som abaixo de 0,5 ou lampejo vermelho entre dois quadros. Ideias: conferir o vermelho
    em mais quadros perto de um som (o worker lê a cada 100 ms); aceitar 0,45 com vermelho se o som identificado
    for consistente com outras pegadas da mesma caixa.
- Botão de diagnóstico local.
- `getImageData` de cerca de 4 MB por quadro no worker de visão (a metade direita, desde a v0.2.2).
- v0.3: preço do tooltip e rótulos em português (o autor troca o idioma do jogo para os testes locais).
  - [x] Rótulos em português (v0.2.4): `public/data/labels/pt.json`, 21 modelos das gravações 2026-11-07-114326 e
    160851 (Vale) e 192442 (Aeroporto), jogo em português: Carga Misteriosa (larguras 1, 2 e 3), Carga Misteriosa
    Incomum (1, 2 e 3), Itens Domésticos, Materiais de Construção, Inflamáveis, Ferramentas, Papel, Itens de Energia (1
    e 3), Colecionáveis (1 e 2), Instrumentos, Suprimentos Médicos, Peças de Computador, Itens Militares (1), Itens
    Militares Incomuns e Colecionáveis Raros (este ainda sem modelo em inglês). A página lê com os dois idiomas juntos;
    a margem de confiança vale contra a melhor das outras categorias.
  - [x] Eletrônicos (1) e Carga Misteriosa Rara (2) em português (v0.2.5), da gravação 2026-11-08-155416 (Aeroporto
    Proibido). "Carga Misteriosa" é o começo de "Carga Misteriosa Rara" e a segunda linha ("Rara") é curta: numa
    leitura perfeita a outra fica em ~0,87, então o arquivo pt usa folga de 0,08 (cada arquivo leva a sua folga nos
    seus modelos, como a nota mínima). As amostras de um modelo agora são alinhadas antes da média (duas amostras a
    1 px uma da outra davam um modelo borrado, que lia a própria categoria com 0,73).
  - [x] Caixa de qualidade revelada partida ao meio (v0.2.5): comprar uma carga revelou a qualidade de 2 caixas
    (gravação 2026-11-08-155416); o fundo ganha a cor da raridade e a divisória entre as células aparece fraca por
    cima (~37–44), e a 1x2 roxa virava 1x1 mais uma caixa fantasma. A borda de caixa agora pede cinza acima de 50
    (`BRIGHT`; as bordas entre caixas ficam em ~60–67).
    Efeito colateral medido: perto do tooltip, a caixa sob o cursor e as vizinhas saem incertas em vez de caixa (com
    40 saía também uma 1x1 fantasma na borda do tooltip); atribuição e categorias iguais nas 11 gravações.
  - [ ] Caixa partida pelo cursor: na 160851 (19:11:08), um quadro com a seta bem na divisa da caixa revelada 2x1
    em (0,1) a lê como duas 1x1, a sessão aceita e, na segunda visita (19:12:30), a caixa fica como 1x1 "sem
    categoria" e a imagem do Portable Jack não é comparada (7 de 8 identificações, antes 8 por acaso de quais
    quadros a sessão aproveitou). A sessão não deveria partir uma caixa conhecida por um quadro com o cursor em cima.
  - [ ] Qualidade revelada: usar a cor do fundo (roxo, dourado...) para ficar só com os itens daquela raridade. O
    rótulo sobre o fundo dourado lê "Carga Misteriosa" com 0,89 (abaixo do 0,9 do pt): a caixa mantém a categoria
    lida antes, mas uma que já chegasse revelada ficaria sem.
  - [ ] Português, Fazenda/Vale/Arsenal: falta Rare Mystery Cargo de 1 e de 3 de largura, mais comum no Proibido e na
    Infecção Severa.
  - [ ] Português, Northridge/TV Station/Aeroporto: faltam Uncommon Collectibles, Military Items de 2 de largura e
    Rare Medical Supplies (também sem modelo em inglês). Itens Militares de 2 pode ser
    lido como Itens Militares Incomuns enquanto não tiver modelo: conferir na próxima gravação.
  - [x] Caixas reveladas ("Reveladas para você: 4 cargas misteriosas de qualidade Roxa"): fundo da cor da raridade e a
    imagem do item a 80% da caixa, centralizada. A página compara a imagem com os ícones dos itens que cabem (cores,
    só nos pixels do ícone) e mostra o item com 100% sem pegar (`vision/revealed.ts`, v0.2.5). Na gravação 160851: o
    item certo dá 0,74–0,92 contra todos os do mesmo tamanho; o segundo, até 0,44; caixa comum, até 0,47. Os 189
    ícones se distinguem entre si com folga de mais de 0,15 (`revealed.icons.test.ts`).
  - [ ] Usar as caixas reveladas como gabarito de itens no replay (som ouvido x item revelado).
  - [x] Preço do tooltip (v0.3, spec `docs/superpowers/specs/2026-11-08-price-filter-design.md`): o worker lê o
    tooltip junto do cursor (só na aba Comprar) com modelos de dígito das gravações (`public/data/labels/digits.json`,
    `build-digits.sh`); o preço bruto (o riscado) fica na caixa, e o switch "Utilizar preço para avaliar" (acima do
    grid, sempre desligado ao abrir) troca a lista pela das pools daquele preço, na hora. Gabarito: 27 de 27 tooltips
    certos em 4 gravações (pt com desconto de 20%, en com vírgula; a 160851 também certa fora da montagem); nas 221
    leituras, todo bruto é preço de pool, menos um tooltip da aba Vender. Replay das 11 gravações: atribuição e categorias iguais às
    da v0.2.5; 149 preços gravados em 90 caixas, 1 descartado (um "8000" lido errado, que não é preço de pool);
    leitura do preço com p95 abaixo de 1 ms por varredura. O preço só vale com o cursor parado na caixa por 250 ms e a
    ponta da seta longe da borda (o tooltip da caixa de antes acompanha o cursor por um instante: sem essa regra,
    até 8 preços por gravação caíam na caixa vizinha).
  - [x] Mais caixas com preço (14/11, gravações 015044 e 125832, "várias caixas sem preço"): o tooltip é procurado em
    todo quadro, só perto do cursor (`tooltipsNear`, ~10 ms), e não só a cada varredura de 350 ms; o nome da categoria
    no alto do tooltip (`vision/tooltip-title.ts`, modelos em `digits.json` → `titles`, `build-titles.sh`) tem de ser o
    da caixa, e então bastam este quadro e o anterior com o cursor nela (vindo de outra caixa da mesma categoria, os
    250 ms); o preço lido entre varreduras espera a próxima e cai se ela viu o estoque mudar, e nada é gravado enquanto
    a sessão espera confirmar um estoque reorganizado. Replay: caixas com preço de 7→14, 6→19, 7→19, 10→20, 10→25, 6→13 e 10→17 nas
    gravações com tooltip, nenhum preço fora das pools (eram 6 só com a procura em todo quadro); atribuição e
    categorias iguais. Resta: tooltip atrasado com a seta sobre o nome (título não lido; 1 caso na 125832) e as
    categorias sem modelo de título (en: Military Items, Uncommon Military Items, Building Materials, Household Items,
    Collectibles...; o modelo só aprende com o cursor parado 300 ms na caixa e o tooltip à mostra: em visitas com o
    mouse rápido, como a 174310, quase nada entra). Os preços lidos entre duas varreduras saem como um evento por caixa
    (eram até 4 iguais no `events.jsonl`).
  - [x] Compra que mantém o desenho do grid (015044, 04:52:42): as 2x2 andaram para trás no mesmo lugar, só com outro
    rótulo, e a 2x3 estava sob o tooltip; a sessão aplicava aos pedaços e perdia pegadas e preços. Agora uma caixa no
    mesmo lugar e tamanho com outro rótulo lido conta como conflito, e com a reorganização pendente a leitura com algo
    coberto e ainda com caixa fora do lugar espera, por no máximo 3 s (`session.ts`, testes em `reflow.test.ts`).
  - [ ] Collectibles de 2 de largura (en) não tem modelo de rótulo: a (2,1) 2x1 da 015044 fica sem categoria.
  - [x] Tooltip largo encostado na borda direita da tela (borda esquerda em x≈1687–1696 em 1080p) não é achado pelo
    `findOverlays`: a coluna do canto direito fica apagada e a regra de tooltip cortado (`TOOLTIP_W`) não vale.
    Feito em 24/12: os dois cantos da esquerda e a borda da imagem (015044, 04:51:54: [1690,361,1920,448]).
  - [ ] Com mais de um perfil em uso, um perfil sem pool naquele preço entra com todas as pools da categoria
    (`profilePriors`): no automático do Field Merchant (perfis 4, 5 e 10) o preço quase não reduz a lista.

- [x] Som e tamanho obrigatórios (v0.3.1): um usuário viu uma caixa 2x3 com um item vermelho a 100% que, comprada,
  era o Mutant Heart Sample (2x3, som de vidro médio). A base (1.0.0.151.17 e a .24 do abi-tracker, iguais nisso) só
  tem o Mutant Heart nos modos de infecção (perfis 7, 8 e 10), mas o jogo o sorteia também fora deles (gravação
  2026-11-08-155416, Aeroporto Proibido: som de vidro com 0,875 numa Carga Misteriosa Incomum 2x3 de 270.000). Sem
  item 2x3 com aquele som no mapa, a lista ignorava o tamanho e mostrava o Vase (2x2, vermelho) com 100%. Agora som e
  tamanho nunca são ignorados: sem item que combine nas listas do mapa escolhido, a busca vai para todos os mapas
  (com a nota no painel), e sem nada lá a lista fica vazia (`candidates.ts`, `rank`).
- [x] Caixa revelada com imagem de bordas fortes não é identificada (gravação 2026-11-29-190317, 22:03:42, Field
  Merchant em modo de infecção, inglês): o jogo revelou uma 2x3 Uncommon Mystery Cargo dourada com o Mutant Heart
  Sample, e o cilindro da imagem cria divisas falsas, então a varredura a lê como 2x1 + 1x1 + 1x1 + 2x1. A
  identificação (`revealedBoxes`) só olha caixas inteiras do quadro, e a caixa nunca é comparada com os ícones (a do
  Titanium Alloy Plate, de imagem lisa, foi). Feito na v0.3.1 (`mergeRevealedPieces`): uma caixa acesa no fundo
  colorido, com categoria lida, absorve os pedaços sem categoria abaixo e à direita dela que formam um retângulo exato
  de cantos coloridos. Só com categoria lida na de cima: com a caixa cortada pelo alto da tela, os pedaços de baixo
  viravam uma caixa falsa. Passar à visão as caixas que a sessão conhece não bastava: a compra reorganiza e revela no
  mesmo instante, e a sessão já guardava a caixa em pedaços. Replay: Mutant Heart identificado na 190317.
- [x] 190317, 22:03:42–48: quatro pegadas com som de vidro ficaram sem caixa ao vivo ("no-box"), logo depois de
  uma compra com revelação; no replay elas vão para caixas 2x3 Uncommon Mystery Cargo, e o gravador não perdeu
  quadros. Provável diferença de quais quadros o ao vivo analisou durante a reorganização.
  Em 24/12 o replay pulando 35% dos quadros ao acaso (`ABI_REPLAY_DROP`, 3 sementes) também põe as quatro em caixas:
  o ao vivo de então era a 0.3.1, sem o contorno das reveladas nem a rolagem pela categoria da 0.3.3.
- [x] Grid lido com a célula em dobro (gravação 2026-11-29-211510, Field Merchant, en): o estoque era quase todo de
  caixas de 2 de largura em colunas pares, e dentro de uma caixa não há linha de célula, então quase todo vão entre
  linhas mede 2 células. Quando a busca com a célula conhecida falha (tooltip, arrasto), a busca na tela toda escolhe
  127,75 px em vez de 63,9 (`pitchOf` fica com o maior candidato que explica 75% dos vãos, `MULTIPLE_SHARE`) e um grid
  de 4 colunas; duas leituras assim e a sessão aceita a troca (`offLattice`), as caixas guardadas vão para linhas e
  tamanhos errados e a célula errada vira a conhecida. No replay: 13 pegadas na caixa errada e 15 sem caixa, 3 preços
  (ao vivo, que analisou outros quadros, acertou as 29 e gravou 19 preços). Ideias: o grid do vendedor tem sempre 9
  colunas (com a célula em dobro sai 4: usar a metade); e a sessão não aceitar mudança de célula de um vendedor já
  conhecido sem ele fechar. Feito na v0.3.1: uma divisória a meia célula presente em mais de 3 células (a borda do
  grid, as caixas de 1 de largura; um tooltip tem no máximo 3) faz usar a metade (sem a célula conhecida, 386 de 668
  quadros saíam em dobro, agora 0); e a sessão com caixas só troca de célula depois de 2 s de leituras seguidas (sem
  caixas, troca na hora: na 2026-11-02-160053 a primeira leitura teve meia célula e nenhuma caixa). A célula em dobro
  não era o que derrubava o replay da 211510: ver o item da rolagem abaixo.
- [x] Rolagem confundida num estoque repetitivo (replay da 2026-11-29-211510): `estimateRowShift` mede a rolagem só
  pelo formato e posição das caixas; com fileiras e fileiras de 2x2 iguais, rolar 0 ou 2 linhas explica quase as
  mesmas caixas, e o replay ancorou errado já na rolagem do começo (13 pegadas na caixa errada, 15 sem caixa; o ao
  vivo acertou as 29, por ter analisado outros quadros). Ideia: casar também os rótulos lidos (a categoria) no
  cálculo da rolagem.
  Em 20/12 `estimateRowShift` passou a casar a categoria lida (uma caixa só casa com outra da mesma categoria ou sem
  categoria lida), o que resolveu a 2026-11-29-190317 (colunas de 2x3 a cada 3 linhas). Falta medir a 211510, que
  não está nas rodadas.
  Medida em 24/12: ainda errada (4 iguais ao ao vivo, 13 na caixa errada, 15 sem caixa). Às 00:15:13.8 um tooltip
  cobria 27 células e só 2 caixas de antes caíam fora dele; as duas casavam com a rolagem certa, mas a fração de 40%
  era contada contra todas as 9, e a sessão punha a vista abaixo de tudo. Agora a fração conta só as caixas que,
  deslocadas, caem inteiras na tela e fora das células cobertas: as 33 pegadas na caixa do ao vivo (linhas com -1
  constante), 174 preços, Graphics Card identificado. A mesma correção desfez o pulo de +8 linhas na 190317 que os
  tooltips novos tinham trazido.
- [x] Caixas reveladas pelo contorno claro (20/12, gravação 2026-12-20-190538): dentro da revelada o jogo desenha as
  divisórias fracas de cada célula e em volta um contorno claro; a imagem do item apaga parte das de dentro e a caixa
  saía em pedaços incertos. `outlinedRevealed`/`joinOutlined` acham a caixa pelo contorno. Ganhos: Sound-Muffling
  Cotton (190538), Car Battery (214632), Mutant Heart Sample 1 min antes (190317); sem mudança nas outras 11.
- [x] Caixas reveladas que o ícone não identifica: o Hydraulic Expander (190538) bate 0,47 com folga de 0,24 (o
  ícone da base tem 43x64 e é outra imagem; não há ícone maior no abi-assets) e o Gold Cube 1x1 (214632) bate 0,58
  com folga de 0,06 (o rótulo cobre a imagem; outros itens dourados ficam perto). Ideia: aceitar nota menor quando a
  folga é grande, medindo falsos positivos nas rodadas.
  Feito em 24/12: a cor do fundo dá a raridade (dourado 5, roxo 4, `rarityOf`) e só os itens dela entram; nota a
  partir de 0,4 vale com folga de 0,2 sobre todos os itens do tamanho (o Expander bate 0,44–0,48 contra ~0,21; nas
  reveladas só de qualidade o melhor fica em até 0,28). O Gold Cube continua de fora (Gold Phone a 0,52).
- [x] `scripts/sync-tracker.mjs` quebrou (29/11): a página do abi-tracker não baixa mais `data/items/index.json` e
  `data/merchant/audio.json` direto; os endereços agora estão nos atributos `data-item-index-url` e
  `data-merchant-audio-url`, e o carregador da página ainda os lê. Corrigido em 03/12. A base 1.0.0.151.24 é igual à
  .17 em tudo (itens, pools, pesos, preços, sons e ícones); só mudam a versão e a data da extração.
- [x] Base 1.0.0.151.17 (27/10) do abi-tracker, que substitui o abibuilder.com como fonte (`scripts/sync-tracker.mjs`).
  A extração reproduz a base antiga campo a campo; o que mudou é do jogo: pesos dos itens em 42 dos 82 grupos (158
  dos 242 pools), o Double-Neck Lute fora de um pool da Mystery Cargo de 70.000, e os perfis sem mapa 6 e 9 (com 68
  pools) fora da base. Itens, tamanhos, sons, categorias, preços das caixas e imagens não mudaram.

## 5b. Rodadas de 24/12 (16 gravações, `r00` a `r09`)

- Tooltips: com a seta sobre o canto de cima à esquerda (o caso comum: o tooltip nasce na ponta da seta) ele não era
  achado; agora sai dos outros cantos. Preços gravados nas 16 gravações de 425 para ~2.500, nenhum fora das pools;
  atribuição e categorias contra o app desktop iguais.
- O nome no alto do tooltip vota na categoria da caixa sob o cursor parado quando ela não tem (a caixa coberta pelo
  tooltip fica incerta e sem leitura do rótulo). Deu o Gold Cube na 214632 (com a categoria, o Gold Phone sai).
- Reveladas: raridade pela cor do fundo; nota menor com folga grande (Hydraulic Expander).
- Página: pegada e avisos acima do grid, painel fixo embaixo em janela estreita, texto do grid que cresce, contraste e
  foco; captura que não religa ao parar durante o começo; erros seguidos da visão param com aviso.
- Replay: `ABI_REPLAY_DROP` (página ocupada), `probe.sh revealed`, linhas com diferença constante contam como iguais.

## 6. Como trabalhar

- Delegar a outros agentes (Codex, Antigravity) só funciona numa sessão aberta pelo Houston: confira
  `echo $HOUSTON_SESSION`. A sessão de 02–03/11 rodava como job em segundo plano do Claude Code, sem isso.
- Cada merge na `master` publica o site. Publicar cedo e calibrar em versões seguintes, com os riscos no README.
- Referências locais: gravações em `C:\Users\<usuário>\abi-ear-spike\2026-11-02-1433\`; o log do app desktop das
  gravações até 03/11 fica em `C:\Users\<usuário>\AppData\Roaming\abi-ear\abi-ear.log`. Os fixtures de teste
  (`tests/fixtures/`) foram exportados uma vez de `abi-ear/tools/export_golden.py` e não mudam mais.

## 5c. Filtros de imagem (NVIDIA) — 24/12

Um usuário com filtros da NVIDIA ficou com a lista vazia. Feito: aba Purchase reconhecida pelo contraste entre as duas
metades da barra (com reserva pelas categorias lidas), calibração dos níveis de cinza pelo grid do vendedor e aviso no
indicador "Vendedor". Medido com filtros simulados (`ABI_REPLAY_FILTER`, `filters.probe.test.ts`): com brilho +40 o
código anterior não atribuía nenhuma pegada nem preço; agora fica perto do resultado sem filtro. Sem filtro as 17
gravações ficaram idênticas.

Em aberto:
- Confirmar com uma gravação ou print do usuário com o filtro ligado (os filtros simulados são aproximações).
- Preto e branco com contraste perde preços (175722: 166 contra 221) e o preset "noite" perde tooltips: o nível do
  texto no tooltip podia ser medido no próprio tooltip.
- Vinheta forte ainda perde ~10% das caixas (a curva é global; precisaria de níveis por região).
- Raridade e caixa levantada ainda dependem de cor: em preto e branco a raridade vira null (compara com todos os itens).
