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
- Se a visão salva acompanhava a última vela, o Eagle mantém a extensão da janela e a posiciona na última vela disponível. Uma visão que exibia dois anos no diário volta a mostrar os dois anos mais recentes.
- Se a visão salva estava em um trecho antigo, o Eagle restaura o intervalo de datas salvo mesmo quando existem velas mais recentes.
- Numa visão desancorada, o painel guarda também a data e a posição horizontal de uma vela de referência. Na troca de ativo dentro do mesmo intervalo e ao abrir o painel em outra aba, essa data fica na mesma posição. Uma última vela visível no meio do gráfico continua desancorada.
- O zoom de um painel existente fica associado a ele. Painéis novos continuam usando o padrão do Eagle ou do template.

## Quantidade de histórico

- Calcular a necessidade de histórico a partir da visão que será aberta e do intervalo do gráfico. A carga inicial varia conforme a faixa padrão ou salva.
- Somar as velas anteriores necessárias para aquecer os indicadores ativos até a primeira vela visível. Dois anos no diário representam cerca de 500 velas para ações dos EUA. Uma SMA de 200 precisa de mais 199 velas anteriores para ter valor desde a primeira vela visível, quando o histórico existe.
- Consultar as faixas já carregadas no cache e buscar apenas as lacunas. Quando houver paginação, continuar até cobrir a visão e o histórico necessário aos indicadores, respeitando os limites do serviço e do provedor.
- Manter o zoom e a faixa escolhida ao carregar blocos parciais. Exibir o estado de carregamento enquanto ainda faltarem dados. Se a faixa exceder o histórico disponível, sinalizar a limitação e manter a visão escolhida.
- Depois de um gesto do usuário, buscar um bloco anterior em segundo plano quando a reserva de velas se aproximar da borda do histórico, contando o aquecimento. Essa busca respeita o orçamento do cache e preserva a posição horizontal do gráfico.

## Critérios de aceite

- Um painel novo abre na faixa padrão, ainda que outro painel tenha sido salvo com um zoom diferente.
- Uma visão de dois anos salva junto à última vela é reaberta na mesma extensão depois da chegada de um novo pregão.
- Uma visão de um período antigo é reaberta nas mesmas datas.
- Uma primeira resposta de 300 velas para uma visão de cerca de 500 preserva a escala salva e carrega o complemento. Se houver uma SMA de 200, também solicita o histórico anterior que estiver faltando.
- Reabrir uma visão já coberta pelo cache reaproveita as velas. Uma sobreposição parcial gera pedidos apenas para as faixas ausentes.

# Gráfico — intervalos diários agrupados

Primeiro bloco dos 20 timeframes: 1D, 2D, 3D, W, 2W, M, 2M, 3M, 6M e 12M para os 1.999 ativos do catálogo. Os intervalos intraday estão na seção seguinte.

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
- Na troca de intervalo, se o novo intervalo não tem visão salva e a última vela está na tela, o gráfico mantém o número de velas visíveis e o espaço depois da última vela. Numa série com menos velas que isso, mostra todas e mantém a proporção do espaço à direita. Enquanto o usuário não mexe no gráfico, essa visão segue igual pelas trocas seguintes, sem encolher ao passar por uma série curta. Com visão salva do intervalo, vale a visão salva.
- A escala de preço manual continua manual na troca de ativo e na troca de intervalo, com o mesmo enquadramento relativo aos preços visíveis. Enquanto chegam as primeiras partes da série (o head e depois os dias mais antigos de um intervalo agrupado), o enquadramento é refeito sobre as velas visíveis, até o primeiro gesto do usuário ou a primeira mudança na escala. Uma série sem velas guarda o enquadramento para a próxima série com velas.
- Valem as demais regras de visão: visão salva por intervalo, data de referência na troca de ativo, posição preservada quando chegam velas.
- Sem velas (série indisponível), a escala de preço não mostra números da série anterior.

# Gráfico — intervalos intraday

Segundo bloco dos 20 timeframes: 1m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h e 12h para os 1.999 ativos, sob demanda. Código: `src/chart/intraday.ts` (agrupamento), `src/chart/liveSession.ts` (sessão em curso) e `server/historyPilot.mjs` (bases e rotina por minuto).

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
- Os pedidos à Alpaca têm prioridade: sessão em curso, depois gráficos abertos, depois a busca antecipada. Um limitador global segura as páginas de qualquer minuto em 180 (`EAGLE_HISTORY_PAGES_PER_MINUTE`), das quais as últimas 10 ficam reservadas para a sessão em curso. O tempo limite de 15 s vale por página, sem contar a espera na fila; o navegador espera até 90 s por uma resposta.
- Ao reabrir um ativo, o serviço lê as faixas gravadas e pede à Alpaca só o trecho ausente, com 5 barras de sobreposição para conferir correções e splits.

## Sessão em curso

- Uma rotina por minuto no serviço atualiza, numa única chamada à Alpaca para até 100 símbolos, todos os ativos pedidos por algum gráfico ou indicador (inclusive o benchmark da linha RS) nos últimos 3 minutos. Ela relê os últimos 15 minutos e substitui as barras pelo horário, sem somar o volume de novo. O ativo que ninguém pede mais sai da rotina.
- No navegador, uma rotina por página pede todos os símbolos exibidos numa só requisição a `/api/chart-live` por minuto e para quando o último gráfico fecha.
- Diário provisório: OHLC da sessão regular e volume de todos os minutos. Aparece no 1D, no W, no M e nos demais agrupamentos que contêm a sessão, sem entrar no SQLite. Quando o diário oficial chega (20:30 ET), ele substitui o provisório uma vez e os agrupamentos são recalculados.

