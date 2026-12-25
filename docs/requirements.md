# Etapa 1 — barra e dropdown

## Visual

- Manter a águia e a marca EAGLE da referência.
- Colocar uma seta pequena e cinza apontada para baixo, junto ao último E, com a ponta dentro da linha de base de EAGLE. A águia, a marca e a seta abrem o mesmo dropdown.
- Exibir Alertas e o espaço da foto de perfil no lado direito da barra. Em dashboards criados pelo usuário, exibir ADD APPS à esquerda de Alertas e no centro da área vazia. Nesta etapa, esses controles são visuais.
- Exibir os nomes dos dashboards em maiúsculas na barra.
- Exibir por padrão uma divisória após EAGLE. O menu de cada divisória permite escolher linha ou bolinha e excluí-la. O menu do botão direito da marca recoloca a divisória inicial.
- Manter o estilo do dropdown de watchlists: fundo preto, texto compacto, divisórias finas e cabeçalhos coloridos. Reduzir sua largura.
- Substituir o laranja dos destaques pelo dourado da águia.

## Estrutura do dropdown

1. Campo Search.
2. Folders e `＋` para entrar ou sair do modo de edição. A edição permite criar, renomear com um clique no nome e excluir com `×`.
3. Dashboard e `＋` para criar na pasta selecionada ou sem pasta.
4. Home aparece na lista geral como dashboard fixo.
5. Markets, Research, Calendars e Journal aparecem como pastas fixas.

## Navegação

- Home pode ser aberto e fixado na barra. Home e as quatro pastas fixas são protegidos contra renomeação e exclusão.
- Uma pasta selecionada filtra a lista e só exibe seus dashboards com pin na barra. Um segundo clique ou o botão de sair da pasta volta à lista completa.
- Os pins da pasta e da lista geral são independentes. Excluir uma pasta deixa seus dashboards soltos e preserva os pins da lista geral. Se um nome já existe entre os dashboards soltos, o item transferido recebe um número.
- Search procura por pastas e dashboards.
- Folders usa links de texto com separadores, como Quick Lists, sem ícones de pasta.
- O painel permanece aberto ao selecionar a pasta ou alterar pins.
- Ao abrir um dashboard fora de uma pasta, a barra mostra o dashboard aberto e todos os dashboards fixados na lista geral.
- Atualizações em tempo real, sem recarregar a página nem desmontar o dropdown.
- Clicar em qualquer área fora fecha o dropdown.

## Decisões iniciais de implementação

- Home começa sem pin, assim como os dashboards criados pelo usuário.
- O pin controla a fixação na barra; removê-lo não fecha a página em uso.
- Persistir a configuração no navegador. Autenticação e sincronização ficam para outra etapa.
- Conteúdo interno das páginas e dashboards fica para etapas posteriores.

# Gráfico — restauração da visão e carga de velas

Requisito para a futura integração entre o salvamento automático da visão do painel e a carga de histórico.

## Visão ao abrir

- Um painel novo usa a faixa padrão definida pelo Eagle. Se o usuário abrir pelo template, usa a faixa definida no template, quando disponível.
- O Eagle salva automaticamente a visão por painel, incluindo o símbolo, o intervalo, a faixa visível e se o gráfico acompanha a última vela.
- Se a visão salva acompanhava a última vela, o Eagle mantém a extensão da janela e a posiciona na última vela disponível. Uma visão que exibia dois anos no diário volta a mostrar os dois anos mais recentes. Desde 10/12/2026, a folga à direita na abertura é a configurada (ver "Gráfico — folga, abertura e pregão").
- ~~Se a visão salva estava em um trecho antigo, o Eagle restaura o intervalo de datas salvo mesmo quando existem velas mais recentes.~~ **Substituída em 10/12/2026:** ao abrir o gráfico ou dar F5, a visão vai para o presente com a folga configurada e o zoom salvo (ver "Gráfico — folga, abertura e pregão").
- Numa visão desancorada, o painel guarda também a data e a posição horizontal de uma vela de referência. ~~Na troca de ativo dentro do mesmo intervalo, essa data fica na mesma posição.~~ **Substituída em 10/12/2026 pela regra das 300 velas** (ver "Gráfico — troca de ativo e de timeframe"). ~~Ao abrir o painel em outra aba, essa data fica na mesma posição. Uma última vela visível no meio do gráfico continua desancorada.~~ **Substituídas em 10/12/2026:** a abertura vai para o presente, e uma visão com a última vela visível guarda o zoom e a folga que estavam na tela.
- O zoom de um painel existente fica associado a ele. Painéis novos continuam usando o padrão do Eagle ou do template.

## Quantidade de histórico

- Calcular a necessidade de histórico a partir da visão que será aberta e do intervalo do gráfico. A carga inicial varia conforme a faixa padrão ou salva.
- Somar as velas anteriores necessárias para aquecer os indicadores ativos até a primeira vela visível. Dois anos no diário representam cerca de 500 velas para ações dos EUA. Uma SMA de 200 precisa de mais 199 velas anteriores para ter valor desde a primeira vela visível, quando o histórico existe.
- Consultar as faixas já carregadas no cache e buscar apenas as lacunas. Quando houver paginação, continuar até cobrir a visão e o histórico necessário aos indicadores, respeitando os limites do serviço e do provedor.
- Manter o zoom e a faixa escolhida ao carregar blocos parciais. Exibir o estado de carregamento enquanto ainda faltarem dados. Se a faixa exceder o histórico disponível, sinalizar a limitação e manter a visão escolhida.
- Depois de um gesto do usuário, buscar um bloco anterior em segundo plano quando a reserva de velas se aproximar da borda do histórico, contando o aquecimento. Essa busca respeita o orçamento do cache e preserva a posição horizontal do gráfico. Desde 25/12/2026 ela também acontece durante o gesto (ver "Navegação pelo histórico").

## Critérios de aceite

- Um painel novo abre na faixa padrão, ainda que outro painel tenha sido salvo com um zoom diferente.
- Uma visão de dois anos salva junto à última vela é reaberta na mesma extensão depois da chegada de um novo pregão.
- ~~Uma visão de um período antigo é reaberta nas mesmas datas.~~ **Substituído em 10/12/2026:** uma visão de um período antigo é reaberta no presente, com a folga configurada e o mesmo zoom.
- Uma primeira resposta de 300 velas para uma visão de cerca de 500 preserva a escala salva e carrega o complemento. Se houver uma SMA de 200, também solicita o histórico anterior que estiver faltando.
- Reabrir uma visão já coberta pelo cache reaproveita as velas. Uma sobreposição parcial gera pedidos apenas para as faixas ausentes.

## Troca de ativo pela watchlist

- As setas ↑ e ↓ percorrem a watchlist na ordem exibida, com filtro, ordenação e fixados, quando o foco está na lista. Um clique em qualquer linha dá o foco. As setas do gráfico continuam movendo o tempo.
- As velas dos próximos ativos da lista são carregadas antes, na direção do percurso, com as séries que os gráficos do ativo escolhido usam: 1 à frente com a lista parada, 3 ao percorrê-la e 5 com a tecla segurada. As medidas estão em `docs/chart-performance.md`.
- O ativo escolhido tem prioridade. O que ficou para trás é cancelado, salvo se outro gráfico ou métrica o usa. Nada é buscado com a aba oculta nem por um minuto depois de uma falha do serviço.
- O gráfico nunca mostra velas de um ativo com o nome de outro (`symbolPrefetch.test.tsx`, `chartRules.test.tsx`).
- As barras de outro intervalo são pedidas quando o mouse para sobre o botão dele.

# Gráfico — intervalos diários agrupados

Primeiro bloco dos 20 timeframes: 1D, 2D, 3D, W, 2W, M, 2M, 3M, 6M e 12M para os 2.017 instrumentos do catálogo (2.002 ações e fundos e 15 pares de cripto). Os intervalos intraday estão na seção seguinte. Os pares de cripto contam dias corridos (ver "Gráfico — cripto").

## Fonte

- Todos os intervalos diários e superiores vêm da mesma série 1D do ativo: o mesmo cache do navegador, o mesmo SQLite e os mesmos pedidos ao serviço. O serviço não ganha séries nem cópias persistentes por intervalo agrupado.
- O navegador converte a necessidade do intervalo em dias: até o fim do período que contém a data pedida, com o máximo de dias úteis que os períodos podem ter (2, 3, 5, 10, 23, 45, 66, 132 e 262), mais um período de folga. Só as faixas diárias que faltam vão ao serviço, e do serviço à Alpaca.
- Trocar entre intervalos cuja faixa diária já está no cache não faz nenhum pedido.
- O 1D segue o fluxo atual de sessão fechada.
- A linha RS nos intervalos diários e agrupados carrega o histórico diário do benchmark para a mesma necessidade do gráfico (faixa exibida e aquecimento) e agrupa como o gráfico. Reaproveita as faixas do cache e pede só o que falta. Nos intervalos intraday vale o mesmo, a partir da base do intervalo.

## Regras de agrupamento

As regras são as do motor do Eagle (`timeframeStart` em `src/chart/demoBars.ts`), com duas correções:

- **2D e 3D:** blocos de dias úteis contados a partir de uma segunda-feira fixa (05/01/1970). Antes, a âncora contava dias corridos, e o fim de semana cortava blocos ao meio a cada semana. Um bloco atravessa o fim de semana quando cai assim (sexta e segunda num 2D).
- **W:** semana de segunda a domingo, datada pela segunda-feira.
- **2W:** pares de semanas contados a partir da mesma segunda-feira fixa e datados pela primeira segunda-feira do par. Antes a data caía numa quinta-feira. A contagem atravessa a virada do ano sem recomeçar.
- **M, 2M, 3M, 6M e 12M:** meses do calendário. Os períodos de 2, 3 e 6 meses começam em janeiro (bimestres, trimestres e semestres) e o 12M é o ano civil.
- **OHLCV:** abertura do primeiro pregão, máxima e mínima do período, fechamento do último pregão e soma dos volumes.
- **Data da vela:** o início do período (segunda-feira, dia 1º ou o primeiro dia útil do bloco), mesmo quando esse dia é feriado ou fim de semana. Assim a data de uma vela não depende de quais dias foram carregados.

## Feriados e fronteiras

- Feriados não têm vela diária e não deslocam a contagem: no 2D e no 3D o bloco que contém o feriado fica com menos pregões. Exemplo: em 2025, o Juneteenth (quinta, 19/06) deixa o bloco de 19 e 20/06 só com a sexta.
- Uma semana que atravessa a virada do ano continua sendo uma semana só. As fronteiras de mês e de ano valem para M a 12M, não para W e 2W.

## Bordas e estabilidade

- Um período cortado pela borda do trecho carregado fica de fora: o primeiro, a não ser que o trecho comece com o histórico ou no primeiro dia do período, e o último, a não ser que o trecho chegue ao fim do período. Assim uma vela agrupada nunca muda quando chegam dias mais antigos ou mais novos; o período cortado aparece completo depois.
- O período atual aparece com os pregões fechados que já tem: numa terça-feira, a vela semanal mostra só a segunda.
- O aviso de início do histórico mostra a data do primeiro pregão, não a do período.

## Visão

- Um intervalo agrupado que acompanha a última vela carrega pelo menos as 300 velas mais recentes, mais o aquecimento dos indicadores ativos; a área visível manda quando pede mais. As 300 velas são uma meta: quando o histórico do ativo é menor, o gráfico abre com as velas que existem e mostra o aviso de início.
- Na troca de intervalo, o zoom, a posição e a folga vêm da tela, também quando o novo intervalo tem visão salva; numa série com poucas velas, o espaçamento e a folga em barras continuam, e o restante do painel fica vazio à esquerda (ver "Gráfico — troca de ativo e de timeframe").
- A escala de preço manual continua manual na troca de ativo, com o mesmo enquadramento relativo aos preços visíveis; na troca só de intervalo, do mesmo ativo, vale a faixa manual exata (ver "Gráfico — troca de ativo e de timeframe"). Na troca de ativo, enquanto chegam as primeiras partes da série (o head e depois os dias mais antigos de um intervalo agrupado), o enquadramento é refeito sobre as velas visíveis, até o primeiro gesto do usuário ou a primeira mudança na escala. Uma série sem velas guarda o enquadramento para a próxima série com velas.
- Valem as demais regras de visão: visão salva por intervalo, troca de ativo e de timeframe pela regra das 300 velas (ver "Gráfico — troca de ativo e de timeframe"), posição preservada quando chegam velas antigas ou a vela em formação muda. Velas novas à direita seguem a regra de 10/12/2026 (ver "Gráfico — folga, abertura e pregão").
- Sem velas (série indisponível), a escala de preço não mostra números da série anterior.

# Gráfico — intervalos intraday

Segundo bloco dos 20 timeframes: 1m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h e 12h para os 2.017 instrumentos, sob demanda. As regras de sessão abaixo valem para ações e fundos; os pares de cripto usam o dia UTC inteiro (ver "Gráfico — cripto"). Código: `src/chart/intraday.ts` (agrupamento), `src/chart/liveSession.ts` (sessão em curso) e `server/historyPilot.mjs` (bases e rotina por minuto).

## Bases

- Três séries guardadas no SQLite, com horário estendido, SIP com atraso e ajuste de split: 1m (gráfico de 1m e sessão em curso), 5m (5m e 15m) e 30m (30m a 12h). Nenhum intervalo agrupado tem cópia própria.
- Primeira resposta de cada base: uma sessão estendida de 1m (960 barras), dez de 5m (1.920) e vinte de 30m (640).
- Uma base mais grossa sai de uma mais fina já guardada quando a fina cobre o trecho; só o que nenhuma cobre vai à Alpaca. O trecho derivado é gravado como da própria base.
- Um split detectado em qualquer base apaga as três bases do ativo juntas, para que nenhuma seja derivada de preços antigos.
- Uma sessão fechada conta como completa mesmo sem barras nos últimos minutos (ativos pouco negociados).
- O 1h antigo dos 17 ativos do piloto continua no serviço, mas o gráfico de 1h agora sai da base de 30m.

## Agrupamento

- Modo regular (padrão): velas ancoradas em 9:30 ET, última vela cortada no fechamento (16:00, ou 13:00 nos pregões reduzidos). No 8h e no 12h, uma vela por sessão.
- Modo estendido: contínuo a partir de 4:00 ET, cortado no fim do pós-mercado (20:00, ou 17:00 nos pregões reduzidos).
- Minutos sem negócio não geram vela. Uma vela cortada pela borda de um trecho carregado fica de fora, para não mudar quando chegam mais barras.
- A troca regular/estendido fica na barra do gráfico e na configuração "Intraday session".

## Abertura

- O gráfico pede só as barras da base que cobrem a área visível (a largura do gráfico, ou a visão salva) e o aquecimento dos indicadores ativos.
- Com o histórico frio, o painel mantém o aviso de carregamento até ter essas velas, ou até a fonte confirmar que não há histórico mais antigo, e só então mostra o gráfico já preenchido. Não há gráfico parcial que cresça na tela.
- As 300 velas recentes (mais o aquecimento) entram na abertura quando já estão no SQLite: o navegador as pede com `source=stored`, que lê só o banco e nunca chama a Alpaca. Nenhuma busca é feita só para chegar a 300.
- O trecho além disso vem quando a pessoa rola em direção à borda (busca antecipada com `priority=background`), sem mudar a posição do gráfico.
- Se a borda for alcançada antes de o trecho chegar, na velocidade atual, o pedido passa a valer como o de um gráfico aberto (sem `priority=background`).
- Os pedidos à Alpaca têm prioridade: sessão em curso, depois gráficos abertos, depois a busca antecipada. Um limitador global segura as páginas de qualquer minuto em 180 (`EAGLE_HISTORY_PAGES_PER_MINUTE`), das quais as últimas 10 ficam reservadas para a sessão em curso. O tempo limite de 15 s vale por página, sem contar a espera na fila; o navegador espera até 90 s por uma resposta.
- Ao reabrir um ativo, o serviço lê as faixas gravadas e pede à Alpaca só o trecho ausente, com 5 barras de sobreposição para conferir correções e splits.

## Sessão em curso

- Uma rotina por minuto no serviço atualiza, numa única chamada à Alpaca para até 100 símbolos, todos os ativos pedidos por algum gráfico ou indicador (inclusive o benchmark da linha RS) nos últimos 3 minutos. Ela relê os últimos 15 minutos e substitui as barras pelo horário, sem somar o volume de novo. O ativo que ninguém pede mais sai da rotina.
- No navegador, uma rotina por página pede todos os símbolos exibidos numa só requisição a `/api/chart-live` por minuto e para quando o último gráfico fecha.
- Diário provisório: OHLC da sessão regular e volume de todos os minutos. Aparece no 1D, no W, no M e nos demais agrupamentos que contêm a sessão, sem entrar no SQLite. Quando o diário oficial chega (20:30 ET), ele substitui o provisório uma vez e os agrupamentos são recalculados.

# Gráfico — folga, abertura e pregão

Decisão de 10/12/2026, a partir do comportamento do TradingView, considerando que o Eagle salva a visão automaticamente. Substitui a reabertura de trechos antigos nas mesmas datas.

**Origem:** **decisão de 10/12/2026** para o que foi decidido nessa data, inclusive os detalhes aprovados na revisão do mesmo dia; **inferida — pendente de aprovação** para o que saiu do código e ainda não foi decidido.

| Regra | Origem | Testes |
|---|---|---|
| Folga à direita padrão de 10 barras, configurável em Settings → Chart → Margins → Right (bars). Antes era 3. | decisão de 10/12/2026 | `chartRules.test.tsx`: "<timeframe>: loads, groups and draws the bars…" (20 testes), "the right margin setting" |
| Com a última vela visível, mudar a configuração deixa a folga exatamente no novo número, qualquer que fosse a folga na tela. Antes, a mudança somava a diferença à folga da tela. | decisão de 10/12/2026 | `chartRules.test.tsx`: "changing it from 3 to 10 sets the space to 10 whatever it was on screen…"; `chartView.test.ts`: "sets the space to the new margin when the newest candle is on screen…" |
| Com a última vela fora da tela, mudar a configuração mantém a visão no lugar. | decisão de 10/12/2026 | `chartRules.test.tsx`: "changing it from 3 to 10…" (parte final); `chartView.test.ts`: "sets the space to the new margin…" |
| Ao abrir o gráfico ou dar F5, a visão vai para o presente com a folga configurada e o zoom salvo, mesmo que a folga na tela fosse outra ou que a visão estivesse num trecho antigo. O zoom é o número de barras que cabem na largura do gráfico. | decisão de 10/12/2026 | `chartRules.test.tsx`: "from an older stretch: the present, with the configured margin and the saved zoom", "keeps the zoom and sets the configured margin over a space chosen by hand", "<timeframe>: loads…" (F5 a partir de um trecho antigo nos 20 timeframes); `chartView.test.ts`: "opens a saved view at the present with the configured margin and the saved zoom" |
| No F5, o modo da escala de preço volta: automática continua automática; manual continua manual, e a faixa salva volta; se a última vela não couber inteira na área do gráfico, a faixa se ajusta o mínimo necessário para ela caber. Primeiro a faixa se desloca, com a mesma amplitude; só se amplia quando a vela é maior que a amplitude. A amplitude é medida na escala em uso: em preço na linear e em proporção entre topo e base na logarítmica. Na escala percentual, a amplitude é medida em preço. A escala é aplicada só depois de as velas carregarem, para não travar o eixo na faixa vazia. O TradingView devolve a faixa exata, sem esse ajuste; o ajuste é uma escolha do Eagle. | decisão de 10/12/2026 | `chartRules.test.tsx`: "an automatic price scale comes back automatic", "a manual price scale comes back with its range, moved or widened as little as needed for the newest bar to fit" (cabe; desloca para baixo e para cima; amplia; logarítmica), "<timeframe>: loads…"; `chartView.test.ts`: "brings a saved manual price range back…" |
| O ajuste da faixa manual só acontece durante a abertura, incluindo a primeira resposta da sessão em curso quando ela faz parte da carga inicial. Depois que o gráfico está pronto, a faixa manual fica fixa, mesmo quando a vela em formação ou velas novas saem dela; um novo arrasto do eixo continua funcionando, e a nova faixa também fica fixa. Vale também para o enquadramento levado numa troca de ativo. A visão salva guarda a escala manual mesmo quando velas chegam logo antes da gravação. | decisão de 10/12/2026 | `chartRules.test.tsx`: "is fitted to the newest bar while the chart opens, then stays fixed as bars leave it, and a new drag works", "carried to another ticker, it is framed on the new prices while they load, then stays fixed too", "is saved as manual when bars arrive just before the save, before the next frame" |
| A escala salva volta ao abrir o painel. Nas trocas dentro da aba vale a escala da tela (ver "Gráfico — troca de ativo e de timeframe"). | decisão de 10/12/2026; decisão de 11/12/2026 | `chartRules.test.tsx`: "shows only the bars of the ticker on screen, keeps the manual scale manual and frames it on the new prices", "a manual price scale comes back with its range…" |
| A primeira resposta da sessão em curso conta como parte da carga inicial: as velas de hoje que se juntam ao histórico gravado não são velas novas, não consomem a folga e ainda entram no ajuste da faixa manual. | decisão de 10/12/2026 | `chartRules.test.tsx`: "a view still being placed after a ticker switch follows the same rule", "is fitted to the newest bar while the chart opens…" |
| Na troca de ativo ou de timeframe, na mesma aba, valem as regras de "Gráfico — troca de ativo e de timeframe": o zoom, a posição e a folga da tela. Uma folga escolhida à mão vale enquanto a aba estiver aberta. | decisão de 10/12/2026; decisão de 11/12/2026 (zoom) | ver "Gráfico — troca de ativo e de timeframe" |
| Quando chegam velas novas no timeframe do gráfico durante o pregão, vale a posição da última vela antes delas, e contam só as velas novas à direita. Com a última vela fora da tela, nada se mexe. Com ela visível, as velas novas consomem a folga que passa da configurada, e o restante faz o gráfico andar; uma folga já menor que a configurada (7, 1) fica como está. Vale com o gráfico ancorado ou desancorado. | decisão de 10/12/2026 | `chartRules.test.tsx`: "a space of 20 is taken up by the new bars down to the margin of 10, then the chart moves", "a space of 12 with three new bars at once ends at 10…", "a space of <espaço>, not above the margin, stays…" (10, 7 e 1), "with the newest bar off screen, new bars move nothing"; `chartView.test.ts`: "new bars at the right take up the space beyond the margin…", "new bars at the right with the newest candle off screen move nothing…" |
| Atualizações da vela em formação e histórico chegando à esquerda não mexem na visão. | decisão de 10/12/2026 | `chartRules.test.tsx`: "an update of the bar in progress moves nothing", "<timeframe>: loads…" (velas antigas sob os mesmos pixels); `chartView.test.ts`: "new bars at the right with the newest candle off screen move nothing, nor do a bar in progress or older bars" |
| A última vela conta como visível enquanto o centro dela estiver dentro da área do gráfico. | decisão de 10/12/2026 | `chartView.test.ts`: "counts the newest candle as visible while its centre is inside the plot" |

## Detalhes inferidos do código, pendentes de aprovação

- **Fim da abertura, para a escala manual:** a abertura termina com a primeira chegada de velas que muda a vela mais recente (a vela em formação) ou traz velas depois dela, exceto a primeira resposta da sessão em curso. Páginas de histórico mais antigo, inclusive os dias que um timeframe agrupado ainda carrega, continuam parte da abertura. O primeiro gesto do usuário no gráfico ou na escala também encerra o ajuste. Testes: `chartRules.test.tsx`, "a manual price scale during the session".
- **Gestos no eixo de preço:** o arrasto, a roda e o duplo clique no eixo passam a salvar a visão, para guardar o modo e a faixa da escala.
- **Formato da visão salva:** `scale` (`auto` ou `manual`) mais `priceLow`/`priceHigh` na manual. A folga salva pode passar de 100 barras, porque uma visão com a última vela visível guarda qualquer folga.

# Gráfico — troca de ativo e de timeframe

Decisão de 10/12/2026: a regra das 300 velas, para a troca de ativo e de timeframe dentro da mesma aba. Substitui a data histórica mantida nas trocas e a folga de F5 ao entrar em outro timeframe na mesma aba, que eram transitórias. A abertura e o F5 seguem "Gráfico — folga, abertura e pregão". Ajustada em 11/12/2026, para a troca ter a mesma sensação do TradingView: o zoom vem da tela, e a troca só de timeframe mantém a faixa manual exata.

| Regra | Origem | Testes |
|---|---|---|
| Zoom, posição e folga: sempre os da tela, também quando o destino tem visão salva nesta aba ou antes do F5, inclusive ao voltar para um timeframe já usado. | decisão de 10/12/2026; decisão de 11/12/2026 (zoom) | `chartRules.test.tsx`: "1D → 4h → 1D: the zoom and the space on screen prevail over the views saved for the destination, also before F5" (1D salvo com 90, 4h com 60 e folga de 5; na tela, 120 e depois 150, com folga de 20), "carries the visible bars and the space on the right to another timeframe, also to one with a saved view" |
| Com a última vela visível, a folga em barras deixada pelo usuário continua. Exemplo: 4h salvo com zoom de 60 barras e folga de 5; saindo do 1D com zoom de 120 e folga de 20, o 4h abre com zoom de 120 e folga de 20. Num painel de mesma largura, com o mesmo espaçamento, a última vela fica no mesmo ponto horizontal. Se o destino tiver poucas velas, aparecem as disponíveis com esse espaçamento, e o espaço restante fica vazio à esquerda; as velas não são ampliadas para preencher o painel. | decisão de 10/12/2026; decisão de 11/12/2026 (zoom e ponto da última vela) | `chartRules.test.tsx`: "1D → 4h → 1D…" (mesmo x da última vela a cada troca), "with the newest bar on screen, a timeframe with few bars keeps the spacing and the space…" (4 semanas, zoom de 120, folga de 20), "shows only the bars of the ticker on screen…" (zoom e folga a cada troca de ativo), "carries the visible bars and the space on the right…" |
| Olhando o histórico, a referência é a data da vela visível mais à direita. As velas do ativo e timeframe de destino são contadas a partir da última, que é a nº 1. Se a data estiver entre as 300 mais recentes, ela fica junto à régua; se for mais antiga, a 300ª fica junto à régua. Na troca de timeframe, vale a vela do destino que corresponde à data, contada no calendário do ativo (num par de cripto, dias corridos em UTC; ver "Gráfico — cripto"). | decisão de 10/12/2026; calendário do ativo pedido em 11/12/2026 | `chartRules.test.tsx`: "another ticker on 1D, the date on the 299th/300th/301st bar of the destination…", "1D to 1W, the date in the 299th/300th/301st week…"; `chartView.test.ts`: "keeps the date on the 299th and 300th bars counted from the newest…", "takes the bar of the destination that holds the date…" |
| O limite conta as velas exibidas no timeframe de destino, não as barras da base de onde ele é agrupado (no 1W, 300 semanas, e não 300 dias). | decisão de 10/12/2026 | `chartRules.test.tsx`: "1D to 1W, the date in the 299th/300th/301st week: the limit counts the weekly bars shown, not the daily bars behind them" |
| Histórico curto, a partir de uma vista histórica: se a data for anterior à primeira vela de uma série com menos de 300 velas, vale o zoom da tela. Se todo o histórico couber nele com a folga configurada, aparecem todas as velas, terminando nessa folga. Se não couber, a primeira vela fica alinhada à esquerda e a janela é preenchida a partir dela, no mesmo zoom; as velas seguintes ficam à direita, e avançar pelo trecho já carregado não faz nova busca. Séries com 300 velas ou mais seguem o limite da 300ª. | decisão de 10/12/2026; decisão de 11/12/2026 (zoom) | `chartRules.test.tsx`: "short history out of an older stretch: 26 weekly bars that fit the zoom show whole…" (zoom de 60, folga de 10), "short history out of an older stretch: 126 daily bars in a window of 80 start at the left edge…" (sem pedidos ao avançar até a última); `chartView.test.ts`: "a date before a history of fewer than 300 bars…" |
| Carga: a área visível e o aquecimento dos indicadores são preenchidos. O cache e o SQLite guardam o trecho até a última vela, de modo que voltar ao presente não busca de novo o que já está coberto; só se busca o que falta para aplicar a regra e preencher a visão. Na ponta, vale a abertura fria já aprovada. | decisão de 10/12/2026 | `chartRules.test.tsx`: "another ticker on 1D…" (aquecimento carregado; da 300ª até a última sem pedir trechos já cobertos), "1D to 1W…" |
| O F5, a escala manual e as velas novas do pregão seguem como em "Gráfico — folga, abertura e pregão"; numa troca de ativo, a escala manual continua manual e é enquadrada nos preços do novo ativo, e a automática continua automática. | decisão de 10/12/2026; decisão de 11/12/2026 (troca de timeframe na linha seguinte) | `chartRules.test.tsx`: "opening the chart again (F5)", "a manual price scale during the session", "another ticker on 1D, the date on the 299th bar…" (escala manual), "another timeframe of the same ticker keeps the exact manual range…" (troca para BRK.A) |
| Escala na troca só de timeframe, do mesmo ativo: a faixa manual exata continua, em preços. Exemplo: AAPL linear de $320 a $370 no 1D continua de $320 a $370 no 4h. Uma vela parcialmente cortada pode continuar cortada. Se nenhuma vela da nova vista ficar dentro da faixa, ela se desloca o mínimo necessário para a vela visível mais à direita (a última vela, ou a que fica junto à régua) caber, com a mesma amplitude e no modo manual; a faixa nunca se amplia, e uma vela maior que a amplitude passa a ocupar a altura toda. | decisão de 11/12/2026 | `chartRules.test.tsx`: "another timeframe of the same ticker keeps the exact manual range, moved with its amplitude when no bar is in it; another ticker frames it" (1D → 4h → 1D com a faixa exata; faixa acima de todas as velas, deslocada até a última vela do 4h) |

## Detalhes inferidos da implementação, pendentes de aprovação

- **Vela visível mais à direita e régua:** é a última vela com o centro dentro da área do gráfico; "junto à régua" é a borda direita dessa vela encostada no eixo de preço. Testes: `chartView.test.ts`, "carries the end of the rightmost bar whose centre is on screen…".
- **Vela correspondente na troca de timeframe:** a última vela do destino que começa antes do fim da vela de origem. Do 1D para o 1h, a última hora do dia; do 1D para o 1W, a semana que contém o dia; do 1W para o 1D, o último pregão da semana. Na troca de ativo, a vela da mesma data ou a anterior a ela. Testes: `chartView.test.ts`, "takes the bar of the destination that holds the date…"; `chartRules.test.tsx`, "1D to 1W…".
- **Carga em duas etapas:** primeiro chegam as 300 velas mais recentes do destino (até mesmo no intraday, cuja abertura fria pede só o que preenche a tela) e a primeira resposta da sessão em curso, que entra na contagem como vela nº 1. Depois chegam as velas da visão e o aquecimento. Enquanto isso, o painel mostra o aviso de carga em vez de desenhar a ponta e pular para a data.
- **Data na vela mais recente do destino:** a visão segue a última vela, sem folga, e as velas novas do pregão seguem a regra de "Gráfico — folga, abertura e pregão". Testes: `chartView.test.ts`, "the newest bar against the axis follows it with no space…".
- **Troca antes de a série anterior chegar:** sem velas na tela, vale a visão que ainda estava sendo colocada (mesmo timeframe, ou outro timeframe quando ela acompanha a última vela, para o zoom da tela prevalecer) ou a visão salva do destino no presente, com a folga configurada (outro timeframe, sem visão a acompanhar). Na troca de timeframe do mesmo ativo, a faixa manual que ainda estava para ser aplicada segue para o destino.
- **Faixa exata durante a carga do destino:** enquanto as partes do destino chegam, a faixa exata é aplicada de novo (e o deslocamento, refeito sobre as velas visíveis), até o primeiro gesto do usuário ou o fim da abertura, como a faixa salva no F5. Na escala percentual, a faixa mantida é a de preços, e os percentuais do eixo passam a ser medidos a partir da primeira vela visível do destino.
- **Visão salva mudada em outro lugar:** só conta quando é do timeframe na tela. Antes, numa troca de timeframe, qualquer visão salva do destino era tomada como mudada por outro painel, e a posição e a folga dela voltavam, contrariando a regra da tela.

# Gráfico — regras comuns aos 20 timeframes

Consolida as regras do gráfico para os 2.017 instrumentos (2.002 ações e fundos e 15 pares de cripto) e os 20 timeframes (1m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1D, 2D, 3D, W, 2W, M, 2M, 3M, 6M e 12M). As regras aprovadas no piloto de 17 ativos em 1h e 1D são o padrão. Cada regra cita os testes que a garantem.

**Origem:**
- **registrada:** a decisão já está nas seções anteriores deste documento ou foi pedida explicitamente (09/12/2026).
- **aprovada em 10/12/2026:** item marcado como aprovado nessa data.
- **inferida — pendente de aprovação:** saiu do código ou dos testes.

**Fluxo real:** `src/chart/chartRules.test.tsx` monta o `ChartPanel` em modo piloto e passa pelo cache do navegador, pela rota `/api/chart-history`, pelo piloto do serviço e por um SQLite temporário. O provedor imita a Alpaca (`test/alpacaMarket.mjs`): calendário da NYSE, pregões reduzidos, horário estendido, atraso SIP de 16 min, paginação, split, falhas e ativos pouco negociados. As velas desenhadas são comparadas com uma referência calculada à parte, a partir dos minutos e dias do provedor. Os testes percorrem a lista de timeframes do Eagle (`TIMEFRAMES`), não uma lista própria.

## Catálogo

| Regra | Origem | Testes |
|---|---|---|
| Os 20 timeframes valem para todos os 2.017 instrumentos do catálogo, pela lupa e pela rota de histórico; nenhum fica restrito aos 17 do piloto. | registrada; 11/12/2026 (2.017) | `chartRules.test.tsx`: "are open to every symbol of the catalog…"; `historyPilot.test.mjs`: "serves the catalog in 1D under its Alpaca symbols" |
| Tickers com hífen da planilha abrem a série do símbolo da Alpaca com ponto (BF-B → BF.B; também BH-A, MOG-A e UHAL-B), e a lupa os acha pelas duas grafias. Formatos do catálogo: 1 a 5 letras e classe com ponto. | registrada | `chartRules.test.tsx`: "are open to every symbol…"; `historyPilot.test.tsx`: "opens a spreadsheet ticker with a hyphen in the series of its Alpaca symbol" |
| Uma grafia por ativo no Eagle, na lupa, no gráfico, na watchlist, nos demais painéis vinculados e no salvamento. A Berkshire usa a grafia da Alpaca nas duas classes, BRK.A e BRK.B, sem alias; o gerador do catálogo (`OWN_SPELLING` em `scripts/history-catalog.mjs`) não recria o alias da planilha. Os pares de cripto usam o ticker sem barra (BTCUSD), e a barra (BTC/USD) só vai à Alpaca. BF-B, BH-A, MOG-A e UHAL-B mantêm a grafia do Eagle. Não há conversão nem migração de layouts salvos com outra grafia. O + da watchlist aceita BRK.A e BTCUSD e abre o ativo no gráfico vinculado. | pedida em 11/12/2026 (substitui a exibição pela grafia da Alpaca do mesmo dia) | `historySymbols.test.tsx`: "adds BTCUSD and BRK.A with the + of the watchlist…", "ranks the exact ticker or alias first…"; `historyPilot.test.tsx`: "opens a spreadsheet ticker with a hyphen…" |
| Lupa: o ativo cujo ticker ou alias é exatamente o texto digitado vem primeiro, antes do limite de 30 resultados, e o Enter abre o primeiro resultado. V mostra e abre a Visa; BRK.A abre a classe A e BRK.B a classe B, cada uma com a sua série. | pedida em 11/12/2026 | `historySymbols.test.tsx`: "ranks the exact ticker or alias first…" |
| BRK.B, USO e UNG são adições explícitas do catálogo (`ADDITIONS` em `scripts/history-catalog.mjs`), mantidas a cada nova geração a partir da planilha: SIP, ajuste de split e os mesmos 20 timeframes. | pedida em 11/12/2026 | `historyPilot.test.mjs`: "serves the catalog in 1D…" (2.002 ações e fundos); `historySymbols.test.tsx` |
| Quatro bases guardadas (1m, 5m, 30m e 1D); o 30m serve ao Regular e ao Extended; no máximo 4 cargas da Alpaca em paralelo. | registrada | `intraday.test.ts`: "groups each timeframe from the coarsest base that never crosses its boundaries"; `chartRules.test.tsx`: "reuses the history…"; `historyIntraday.test.mjs`: "Alpaca limiter"; `historyStore.test.mjs`: pico de 4 cargas (`peakRunning`) |

## Visão

| Regra | Origem | Testes |
|---|---|---|
| Posição no tempo: a visão salva que acompanha a última vela reabre na última vela com o mesmo zoom; a abertura e o F5 seguem a decisão de 10/12/2026 (presente, folga configurada). | registrada; decisão de 10/12/2026 | `chartRules.test.tsx`: "<timeframe>: loads, groups and draws the bars…" (20 testes); `chartView.test.ts`: "saves a view that follows the newest bar as its extent…", "opens a saved view at the present…" |
| Zoom e folga à direita: o zoom do usuário é salvo e reaberto; um painel novo abre com a folga padrão de 10 barras. | registrada; decisão de 10/12/2026 (10 barras) | `chartRules.test.tsx`: "<timeframe>: …" |
| Abertura com pelo menos as 300 velas mais recentes (mais o aquecimento) nos agrupados; no intraday, o que cobre a área visível e o aquecimento, e as 300 quando já estão no SQLite. Com histórico menor, mostra o que existe e o aviso de início. | registrada | `chartRules.test.tsx`: "<timeframe>: …", "short history…"; `intradayOpening.test.tsx`: "asks Alpaca-backed ranges only for the need…" |
| Chegada de velas antigas não move a visão: as mesmas velas ficam sob os mesmos pixels, com o mesmo espaçamento, e as velas já formadas não mudam. | registrada | `chartRules.test.tsx`: "<timeframe>: …"; `scrollKeep.test.ts`: "keep the candles under the same pixels and the manual price scale" |
| Escala manual continua manual na rolagem, na troca de ativo e na troca de timeframe. Na troca de ativo, se ajusta à faixa de preços do novo ativo; na troca só de timeframe, vale a faixa exata (ver "Gráfico — troca de ativo e de timeframe"). | registrada; decisão de 11/12/2026 | `chartRules.test.tsx`: "<timeframe>: …", "shows only the bars of the ticker on screen, keeps the manual scale manual…", "another timeframe of the same ticker keeps the exact manual range…"; `chartView.test.ts`: "moves a manual price range between symbols…" |
| Enquanto o novo ativo carrega, o eixo vazio não aceita arrasto, e a escala só aceita gestos depois de ajustada às velas (71fd1af). | registrada | `scrollKeep.test.ts`: "dragging the price axis while the first candles load"; `chartRules.test.tsx`: "shows only the bars of the ticker on screen…" |
| Troca de timeframe, com ou sem visão salva: o zoom, a posição e a folga vêm da tela (regra das 300 velas). | registrada; decisão de 11/12/2026 (visão salva) | `chartRules.test.tsx`: "carries the visible bars and the space on the right…", "1D → 4h → 1D…"; `chartView.test.ts`: "chart view across timeframes" |
| Na troca de ativo, nenhuma vela do ticker anterior aparece sob o novo símbolo, nem durante a carga. | registrada | `chartRules.test.tsx`: "shows only the bars of the ticker on screen…" (históricos com movimentos e volumes distintos), "a load cancelled by a ticker switch is not a failure, and the new ticker shows only its own bars" |

## Histórico e agrupamento

| Regra | Origem | Testes |
|---|---|---|
| Reaproveitamento: os timeframes diários dividem a série 1D; Regular e Extended dividem a base de 30m; voltar a uma faixa em cache não faz pedido. | registrada | `chartRules.test.tsx`: "reuses the history…"; `historyTimeframes.test.tsx`: "shares one daily series among the timeframes…" |
| Velas formadas de 2D, 3D, 2W e dos meses múltiplos não mudam quando chega histórico mais antigo. | registrada | `chartRules.test.tsx`: "<timeframe>: …" (2D, 3D, 2W, 2M, 3M, 6M, 12M); `historyTimeframes.test.tsx`: "leaves out the periods a loaded stretch cuts…" |
| Vela em formação e diário provisório: o provisório aparece no 1D, W e M e é substituído uma vez pelo oficial, sem somar o volume duas vezes. | registrada | `chartRules.test.tsx`: "replaces the provisional daily bar with the official one once…"; `liveSession.test.tsx`: "shows the provisional daily bar in 1D, W and M…" |
| 4h, 6h, 8h e 12h: no Regular, ancorados em 9:30 e cortados no fechamento; no Extended, a partir de 4:00 e cortados no fim do pós-mercado; o mesmo relógio na troca de horário de verão; pregão reduzido às 13:00 (17:00 no Extended). | registrada | `chartRules.test.tsx`: "<timeframe>: cuts Regular and Extended bars at the session limits…" (4h, 6h, 8h, 12h); `intraday.test.ts`: "anchors regular bars at 9:30…", "ends a shortened session at 13:00…", "keeps the same clock boundaries…" |
| Baixa liquidez: minutos sem negócio não geram vela, nas bases e nos agrupados. | registrada | `chartRules.test.tsx`: "low liquidity…"; `intraday.test.ts`: "makes no bar for minutes without trades…" |
| Histórico longo: 12M desde o primeiro pregão de 2016. | registrada | `chartRules.test.tsx`: "long history…" |
| Split: todas as velas na tela são ajustadas, inclusive as agrupadas. | registrada | `chartRules.test.tsx`: "a split adjusts every bar on screen…"; `historyPilot.test.tsx`: "drops the whole series when an older range reveals a split…" |
| RS intraday: a linha compara cada vela com a vela do benchmark do mesmo horário. Num ativo com lacunas de negociação, o benchmark é pedido pelas datas que as velas do gráfico cobrem, não pela mesma quantidade de velas. | registrada (alinhamento pelo horário); aprovada em 10/12/2026 (pedido pelas datas) | `chartRules.test.tsx`: "RS line intraday: a thinly traded asset is compared with the benchmark bar of the same time"; `historyTimeframes.test.tsx`: "asks for the benchmark over the dates of a thinly traded chart, not for its count of bars" |

## Navegação pelo histórico

Pedido em 25/12/2026. Código: `src/chart/historyTravel.ts` (quando pedir e quanto), `historyPilot.ts` (cache) e `ChartPanel.tsx`. Medições em `docs/chart-history-performance.md`.

| Regra | Testes (`historyTravel.test.tsx`) |
|---|---|
| Velas antigas são pedidas durante o gesto (arrasto, roda, zoom, teclado, toque), antes de a borda aparecer. | "asks for older bars with the button still down…" |
| A chegada delas não muda as velas sob os pixels, o zoom nem a escala manual, e nada é salvo com o botão pressionado. | o mesmo; "zooming in and out while they arrive…" |
| Quanto mais rápido o gesto e mais lenta a conexão, mais cedo e maior o pedido. | "a faster drag and a slower connection…" |
| Um trecho já carregado não é pedido de novo, no navegador nem na Alpaca. | "AAPL from 2026 to 2020…"; "another panel over the same SQLite file…" |
| Nada é pedido antes da primeira vela do ativo. | "weekly chart…"; "a recent listing…" |
| Com o serviço em falha, as velas ficam e os pedidos param até "Retry" ou uma pausa crescente (2 s a 60 s). | "while the service fails…" |
| Indicadores depois de uma viagem têm os valores de um cálculo completo sobre as mesmas velas. | "5/10/20 studies after a trip…" |
| Trocar de ativo ou de timeframe no meio de uma carga mostra só as velas do novo. | "another ticker/timeframe while older bars are on their way…" |
| Um gráfico movido pela sincronização carrega o próprio histórico. | "a chart moved by the one it is synchronized with…" |
| Uma viagem longa libera espaço das séries que nenhum gráfico mostra, da usada há mais tempo para a mais recente. | "a long trip makes room…" |

# Gráfico — cripto

Pedido em 11/12/2026. Quinze pares em dólar: AAVE, ADA, AVAX, BCH, BTC, DOGE, DOT, ETH, GRT, LINK, LTC, SOL, UNI, XRP e XTZ (`CRYPTO_PAIRS` em `src/chart/historyUniverse.ts`). Código: `server/historyPilot.mjs` (mercado `CRYPTO`), `src/chart/intraday.ts` (modo `continuous`), `src/chart/demoBars.ts` (`calendar`), `src/chart/liveSession.ts`.

## Símbolos

- O ticker do Eagle é o par sem barra (BTCUSD, AAVEUSD, AVAXUSD, LINKUSD…): é ele que se digita na lupa e no + da watchlist, que aparece no gráfico e nos painéis e que é salvo. A grafia com barra (BTC/USD) só é usada na consulta à Alpaca. Revisado em 11/12/2026: substitui a exibição como BTC/USD e as grafias abreviadas da planilha (AAVUSD, AVAUSD, LNKUSD).
- BCH (Banco de Chile, ação) e BCH/USD (cripto) são instrumentos diferentes.

## Fonte e séries

- Barras da Alpaca em `/v1beta3/crypto/us/bars`, sem `feed` nem `adjustment`. As mesmas bases (1D, 1m, 5m e 30m), o mesmo carregamento sob demanda, o mesmo SQLite, o mesmo cache e as mesmas regras de visão das ações.
- As chaves das séries separam os mercados: `v1|crypto|us|<PAR>|<INTERVALO>` contra `v1|sip|split|<ATIVO>|<INTERVALO>`.
- Barras válidas com volume zero (minutos sem negócio de um par pouco negociado, como XTZ/USD) são mantidas.
- Sem atraso SIP: a consulta chega até o minuto atual.

## Calendário

- Calendário contínuo de 24 h, inclusive sábado e domingo. Cada dia UTC é uma sessão, com virada à meia-noite UTC. O tempo do gráfico de um par é o instante UTC (nas ações é o relógio de Nova York); o eixo e a data da legenda convertem para o fuso escolhido no gráfico, como nas ações.
- Intraday: velas do relógio UTC a partir da meia-noite (o 4h em 0, 4, 8, 12, 16 e 20 h UTC; o 8h em 0, 8 e 16 h), sem corte de pregão.
- 2D e 3D: blocos de dias corridos, contados da mesma segunda-feira fixa (05/01/1970); o fim de semana entra como qualquer outro dia. W começa na segunda-feira UTC e tem sete dias; 2W, M, 2M, 3M, 6M e 12M seguem o calendário, como nas ações. A conversão da necessidade em dias usa dias corridos (2, 3, 7, 14, 31, 62, 92, 184 e 366).
- Diário: a vela 1D da Alpaca, alinhada à meia-noite UTC. O dia é considerado fechado 5 minutos depois da meia-noite UTC (`CRYPTO_AVAILABLE_MINUTES`, hipótese a medir na Alpaca); até lá ele continua sendo a sessão em curso.
- Regular e Extended valem só para ações e fundos: num par de cripto a configuração "Extended hours" some do menu e uma sessão Extended salva não se aplica. A legenda mostra "Alpaca Crypto · 24h UTC".
- A contagem regressiva fecha a vela no relógio UTC, em qualquer dia da semana.

## Troca de ativo e de timeframe (regra das 300 velas)

- O fim da vela mais à direita sai do calendário do ativo de origem: num par de cripto, dias corridos em UTC (um 2D de sexta e sábado termina à meia-noite de domingo; um 3D de sábado a segunda, à meia-noite de terça). Essa referência é encaixada no timeframe de destino, na vela que a contém, e depois vale o limite da 300ª vela mais recente do destino.
- Exemplo: em BTCUSD 2D, com a vela de sexta e sábado junto à régua, a troca para 4h põe junto à régua a vela de sábado às 20h UTC, que fecha à meia-noite de domingo.
- Numa troca de ativo intraday entre uma ação e um par de cripto, o fim da vela é o mesmo instante nos dois relógios (Nova York e UTC). Nos timeframes diários e superiores, a referência é a data.

## Linha RS intraday contra o SPY

- Num par de cripto em timeframe intraday, cada vela é comparada no instante em que termina (UTC) com o SPY da última vela já fechada nesse instante, do pregão regular do mesmo dia em Nova York, com o horário de verão. A vela do SPY fica disponível ao fechar; uma vela ainda aberta do SPY nunca entra numa vela de cripto que termina antes dela. O SPY vem da base do gráfico (1m, 5m ou 30m) no pregão regular.
- Fora do pregão regular do SPY (noites, fins de semana, feriados e depois de um fechamento antecipado) a linha fica pausada: uma lacuna, que termina quando houver de novo vela válida do SPY. As velas do par continuam sendo atualizadas normalmente.
- Entre ações e nos timeframes diários e superiores, a linha RS continua como antes (vela do benchmark do mesmo horário ou da mesma data).

## Sessão em curso

- A vela em formação é atualizada também nos fins de semana, pela mesma rotina em lote por minuto (no serviço e na página). Cada símbolo da resposta de `/api/chart-live` traz a sua `session`: o dia UTC de um par, o pregão de uma ação (que fica de fora fora do pregão).
- Diário provisório de um par: OHLC e volume de todos os minutos do dia UTC.
- Virada à meia-noite UTC: até o dia anterior ser guardado (00:05 UTC), a sessão em curso continua sendo o dia anterior, e os primeiros minutos do novo dia chegam junto com ela, sem esperar. O diário provisório do dia anterior conta só os minutos dele. Quando o novo dia vira a sessão em curso, a página guarda os minutos e o diário provisório do dia anterior até o histórico gravado tê-los. Nenhuma vela fica faltando, e nenhuma vela ou volume entra duas vezes.

## Testes

| Regra | Testes |
|---|---|
| Endpoint, chaves por mercado, dia UTC fechado, fim de semana, volume zero, faixas do SQLite e virada à meia-noite no serviço. | `historyCrypto.test.mjs` |
| Zoom, folga, escala manual, histórico ao rolar, F5 e 300 velas nos 20 timeframes de um par. | `chartRules.test.tsx`: "BTCUSD <timeframe>: loads, groups and draws the bars…" (20 testes), "BTCUSD 1D to 1W, the date in the 301st week…", "ETHUSD to BTCUSD: another ticker on 1D…" |
| Regra das 300 velas com o calendário do par: 2D e 3D atravessando o fim de semana, e a troca de ativo intraday entre os relógios de Nova York e UTC. | `chartRules.test.tsx`: "BTCUSD 2D to 4h…", "BTCUSD 3D to 1D…", "BTCUSD 3D to 4h…", "ZTS to BTCUSD on 4h…" |
| Velas de sábado e domingo em 1m, 4h, 1D e 1W, 4h a partir da meia-noite UTC, sem Regular e Extended. | `chartRules.test.tsx`: "BTCUSD in 1m, 4h, 1D and 1W…", "AAVEUSD in 1m, 4h, 1D and 1W…" |
| Vela em formação no fim de semana e virada à meia-noite UTC sem lacuna, sem vela nem volume repetidos. | `chartRules.test.tsx`: "BTCUSD: the bars in progress go on over the weekend and across midnight UTC…" |
| RS intraday contra o SPY: comparação pelo instante, só com velas do SPY já fechadas, pausa fora do pregão regular (fim de semana, feriado, fechamento antecipado) e retomada. | `chartRules.test.tsx`: "RS line of BTCUSD on 1h against SPY…"; `historyTimeframes.test.tsx`: "RS line of a crypto pair intraday against SPY" |
| 2D, 3D e W em dias corridos; contagem regressiva em UTC. | `historyTimeframes.test.tsx`: "counts calendar days for a crypto pair…"; `chartCountdown.test.ts`: "num par cripto conta no relógio UTC…" |

# Gráfico — avisos e registro

## Avisos na tela

Os textos em inglês foram aprovados em 10/12/2026.

| Estado | Aviso | Origem | Testes |
|---|---|---|---|
| Carregando, sem velas | "Loading historical bars…" | registrada; texto aprovado em 10/12/2026 | `historyNotices.test.tsx`: "tells loading, no bars, a failure and a short history apart" |
| Abertura terminou sem nenhuma vela | "No <timeframe> bars for <ativo>", sem Retry; também no intraday, que antes ficava em "Loading" | registrada; texto aprovado em 10/12/2026 | `historyNotices.test.tsx`: "tells loading, no bars…"; `chartRules.test.tsx`: "tells and records an opening that ended without bars, daily and intraday, apart from a load" |
| Falha na abertura | "Could not load historical bars", com Retry | registrada; texto aprovado em 10/12/2026 | `chartRules.test.tsx`: "a provider failure keeps the bars on screen…", "records a failed opening and a failed scroll as failures…" |
| Falha das velas antigas | "Could not load older bars", com Retry; as velas carregadas ficam | registrada; texto aprovado em 10/12/2026 | `chartRules.test.tsx`: "a provider failure…", "records a failed opening and a failed scroll…"; `historyNotices.test.tsx`: "names the date of a failed older stretch" |
| Histórico curto | "History starts <data>" | registrada; texto aprovado em 10/12/2026 | `chartRules.test.tsx`: "short history…" |

- O serviço responde 404 `reason: no-bars` para uma série sem velas e 502 com um código curto para uma falha (`server/README.md`). O navegador guarda a série vazia por 10 min antes de consultar de novo. **Aprovado em 10/12/2026** (espera de 10 min). Testes: `historyNotices.test.tsx`, "end an opening without bars as empty and complete, and keep it until the TTL"; `server/historyNotices.test.mjs`, "answers a series without bars with 404 no-bars…".

## Registro

| Regra | Origem | Testes |
|---|---|---|
| Registrar separadamente uma abertura que terminou sem nenhuma vela (`empty`, em qualquer timeframe) e uma falha de consulta (`failure`). | registrada | `server/historyNotices.test.mjs`; `chartRules.test.tsx`: "tells and records an opening that ended without bars…", "records a failed opening and a failed scroll as failures with their reason…" |
| Desconsiderar cargas em andamento, cargas canceladas e o fim normal do histórico na rolagem. | registrada | `historyNotices.test.tsx`: "posts a notice once per window and page, and never a cancelled load"; `chartRules.test.tsx`: "records a failed opening and a failed scroll…", "a load cancelled by a ticker switch is not a failure…" |
| Nenhuma consulta extra à Alpaca para diagnosticar um aviso: o serviço só grava o que o gráfico viu. | registrada | `chartRules.test.tsx`: "tells and records an opening that ended without bars…" (contagem de chamadas ao provedor) |
| Tabela `notices` no SQLite do serviço, com ticker exibido, símbolo consultado, timeframe, sessão, base, faixa, motivo, primeira e última ocorrência e contagem. | registrada | `server/historyNotices.test.mjs`: "adds an equivalent notice to its row within the window…" |
| Teto de 2.000 linhas (`EAGLE_HISTORY_NOTICES_MAX`); saem as vistas há mais tempo. | registrada; aprovada em 10/12/2026 (2.000) | `server/historyNotices.test.mjs`: "keeps at most maxNotices rows, dropping the ones seen longest ago" |
| Ocorrências equivalentes (todos os campos iguais) numa janela de 60 min após a última (`EAGLE_HISTORY_NOTICES_WINDOW_MINUTES`) somam na mesma linha. O navegador espera pelo menos 10 min antes de reenviar o mesmo aviso. | registrada; aprovada em 10/12/2026 (60 min e 10 min) | `server/historyNotices.test.mjs`: "adds an equivalent notice to its row within the window…"; `historyNotices.test.tsx`: "posts a notice once per window and page…" |
| Motivos: `no-bars` ou `none-in-session` (a base tem velas, mas nenhuma na sessão escolhida) para `empty`; `alpaca-http-<status>`, `timeout`, `page-limit`, `invalid-response`, `adjustment`, `unavailable`, `http-<status>` ou `network` para `failure`. | aprovada em 10/12/2026 | `server/historyNotices.test.mjs`: "answers a series without bars with 404 no-bars, and a failure with 502 and its reason only"; `historyNotices.test.tsx`: "tell a failure apart with its reason and the request…" |
| Consulta em `GET /stats/notices`, com o mesmo token das rotas administrativas; os registros continuam depois de reiniciar com o mesmo SQLite. | registrada | `server/historyNotices.test.mjs`: "records a notice behind the token and lists it on /stats/notices, after a restart too", "keeps the notices across a restart with the same file" |
| No Railway, a persistência depende do volume do `EAGLE_HISTORY_DB`. | registrada — a confirmar na publicação | — |
