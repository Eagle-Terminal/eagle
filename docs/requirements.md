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
