import { marketFields } from './fields.ts';
import { technicals } from './technicalContract.ts';
import { components } from './components.ts';
import { nativeComponents, nativeGuide } from './uiContract.ts';
import type { Mode } from './extension.ts';

import { integrationMethods } from './integrationContract.ts';
export { integrationMethods };
export const version = '2.9.0';
export const historyFields=['date','week','openTime','closeTime','open','high','low','close','volume'] as const;
export type Entry = Readonly<{
  id:string;
  name:string;
  category:string;
  description:string;
  kind:'field'|'function'|'component';
  status:'available'|'planned';
  mode?:Mode;
  type:string;
  aliases:readonly string[];
  canonicalId?:string;
  unit?:string;
  signature?:string;
  example?:string;
}>;

// Também define a lista de operações que podem atravessar a fronteira do worker.
export const methods = {
  get: {
    name:'Consultar um ativo', type:'number | string | null | objeto',
    signature:'eagle.get(symbol, field | fields)',
    description:'Retorna um valor ou um objeto com as chaves solicitadas. No painel local, uma consulta explícita pode carregar o histórico do ativo no período atual. Sem dados para o ativo ou histórico suficiente, o valor é null.',
    example:'eagle.get(eagle.universe()[0], ["price", "rsi14"])',
  },
  quotes: {
    name:'Cotações diárias em lote', type:'{total, rows, offset, coverage?}',
    signature:'eagle.quotes(universe, {fields?, filters?, sort?, order?, limit?, offset?}?)',
    description:'No painel local, consulta a última sessão diária encerrada. Campos padrão symbol, price, changePct e volume. Até 5.000 símbolos, 32 colunas de mercado e 120.000 valores. Campos de preço, médias, RSI, volume e classificação. Use SMA9 ou MA9 para uma média simples de 9 fechamentos. Períodos de 1 a 750. coverage detalha sessões, ativos recebidos e ausentes antes dos filtros. Sem dados, a linha não entra no ranking.',
    example:'eagle.quotes(["AAPL","MSFT"], {fields:["symbol","price","sma50","rsi14"]})',
  },
  universeInfo: {
    name:'Cobertura do universo', type:'{symbols, status, total, covered, missing, reason?}',
    signature:'eagle.universeInfo(universe)',
    description:'Retorna os símbolos e a cobertura do cadastro do Eagle antes das cotações. Aceita all, SP500, NASDAQ100, DowJones, Russell2000, sector:Nome, industry:Nome, watchlist:Nome ou lista de tickers. Índices e setores exigem classificação disponível. Uma composição parcial ou ausente é indicada por partial ou unavailable.',
    example:'eagle.universeInfo("SP500")',
  },
  query: {
    name:'Filtrar e ordenar ativos', type:'objeto[]',
    signature:'eagle.query({fields, universe?, filters?, sort?, order?, limit?, offset?})',
    description:'Retorna até 500 linhas, apenas com os campos pedidos. Combine filtros por igualdade ou gt, gte, lt, lte e eq. Para texto parcial use {symbol:{contains:"beta"}} sem distinguir maiúsculas. Use asc ou desc e um universo opcional como em eagle.scan. Para saber o total, use eagle.scan.',
    example:'eagle.query({fields: ["symbol", "price", "rsi14"], filters: {rsi14: {gte: 50}}, sort: "rsi14", order: "desc", limit: 10})',
  },
  scan: {
    name:'Varrer e paginar o mercado', type:'{total, rows, offset}',
    signature:'eagle.scan({fields, universe?, filters?, sort?, order?, limit?, offset?})',
    description:'Filtra e ordena até 5.000 ativos antes de paginar. total conta os resultados antes do corte, rows contém os campos solicitados e offset é o número de linhas puladas (0 a 5.000). Use de 1 a 64 campos, limit de 1 a 500 (padrão 100). Mesmos filtros de query. Omita universe para percorrer as séries carregadas. Uma lista de símbolos segue o intervalo do painel, com os limites de history quando exige séries. Universos nomeados usam cotações diárias no painel local. Para pedir o fechamento diário de uma lista, use eagle.quotes.',
    example:'eagle.scan({universe:"SP500",fields:["symbol","changePct","volume"], sort:"changePct", order:"desc", limit:25, offset:0})',
  },
  universe: {
    name:'Ativos disponíveis', type:'string[]',
    signature:'eagle.universe(universe | {period}?)',
    description:'Sem argumentos lista as séries carregadas. Aceita nomes como "all" e "watchlist:Nome". Com {period:"D"} descobre as séries diárias disponíveis em history, sem mudar o gráfico ou o conjunto de get. Use //@universe weekly para o conjunto semanal.',
    example:'eagle.universe()',
  },
  history: {
    name:'Histórico de um ativo', type:'Bar[] | WeeklyClose[]',
    signature:'eagle.history(symbol?, {period?, limit?, fields?}?)',
    description:'Até 5000 barras confirmadas (200 por padrão). Em painéis locais, consulte um ou vários símbolos do catálogo e trate uma resposta inicial vazia. O painel é recalculado quando o histórico chega. Em //@universe weekly retorna semanas com OHLCV. Peça campos com fields:["date","close"] para economizar espaço. Aceita week, date, openTime, closeTime, open, high, low, close e volume. Ao pedir date em fields, D e W usam AAAA-MM-DD. Os dados diários explícitos alcançam o fim do gráfico, inclusive dias da semana ainda aberta.',
    example:'eagle.history(eagle.universe()[0], {limit: 60})',
  },
  security: {
    name:'Série de outro ativo ou intervalo', type:'(number | null)[]',
    signature:'eagle.security(symbol, period, field?)',
    description:'Último valor confirmado em cada barra do gráfico. Use "" para o ativo atual, minutos em texto, D, W ou M. O campo pode ser OHLCV (padrão close), hl2, hlc3, ohlc4, openTime, closeTime ou {ta, args, output}. A saída de uma tupla começa no índice 0.',
    example:'eagle.security("", "W", {ta: "ema", args: [10]})',
  },
  securityLowerTF: {
    name:'Intrabarras por candle', type:'(number | null)[][]',
    signature:'eagle.securityLowerTF(symbol, period, field?)',
    description:'Um array por barra do gráfico, com todas as observações do intervalo menor contidas nela. Mesmos campos de eagle.security. Exige uma série menor disponível.',
    example:'eagle.securityLowerTF("", "15", "close")',
  },
  stages: {
    name:'Histórico de estágios e sinais', type:'WeekResult[]',
    signature:'eagle.stages(symbol?, {averages?, slopeWeeks?, flatBand?, baseWeeks?, confirmCloses?, limit?}?)',
    description:'Classifica todo o histórico semanal e retorna as últimas limit semanas (1 a 260). Cada item tem week, close, stage e evaluating (S1 a S4 ou null), averages (por período, com value e slope), signal e failedSignal ({kind,week,level}) e confirmation ({from,to,signal}). Sem dado retorna null em cada propriedade. Padrões 10/40, inclinação de 4, faixa plana de 0,0025, base de 26 e um fechamento de confirmação.',
    example:'eagle.stages(eagle.universe()[0], {averages: [30]}).at(-1)',
  },
  templates: {
    name:'Modelos nativos do Builder', type:'objeto[]',
    signature:'eagle.templates()',
    description:'Retorna uma lista vazia quando não há modelos nativos instalados. As criações privadas ficam fora da lista.',
    example:'eagle.templates()',
  },
  pine: {
    name:'Executar um estudo Pine', type:'objeto',
    signature:'eagle.pine(code)',
    description:'Executa o código Pine no gráfico. Retorna title, type, labels, series, latest, components, markers, alertCount e alerts históricos. Use o mesmo texto em ui.chart para exibir um indicador.',
    example:'eagle.pine("plot(close)").latest',
  },
  context: {
    name:'Origem e intervalo', type:'objeto',
    signature:'eagle.context()',
    description:'Retorna source (csv ou local), period do SDK, weekly e version. A série bars e ta continuam no intervalo original do gráfico.',
    example:'eagle.context()',
  },
  describe: {
    name:'Detalhar um recurso', type:'Entry | null',
    signature:'eagle.describe(id)',
    description:'Consulta por ID, nome ou alias inequívoco e informa descrição, unidade, exemplo e disponibilidade. Retorna null quando não há correspondência.',
    example:'eagle.describe("stageAnalysis")',
  },
  search: {
    name:'Buscar no Registry', type:'Entry[]',
    signature:'eagle.search(text, options?)',
    description:'Busca por palavras, ID ou alias. Aceita status, kind, mode (calculated, input ou provider), offset e limit (50 por padrão, até 100 por página).',
    example:'eagle.search("força relativa")',
  },
  list: {
    name:'Listar por categoria', type:'Entry[]',
    signature:'eagle.list(category?, options?)',
    description:'Lista recursos por categoria ou todos se ela for vazia. Aceita status, kind, mode (calculated, input ou provider), offset e limit (50 por padrão, até 100 por página).',
    example:'eagle.list("", {kind: "field", status: "available"})',
  },
} as const;

export const widgets:readonly Entry[] = [...components,{
  id:'ui.chart', kind:'component', name:'Gráfico de indicador', type:'JSX', category:'Painel visual',
  status:'available', aliases:['chart'], signature:'ui.chart(title, pineCode?, length?)',
  description:'Gráfico interativo com candles, séries, desenhos, tabelas e alertas históricos. Aceita um indicador Pine. Exibe de 2 a 200 barras do gráfico, 63 por padrão.',
  example:'ui.chart("Fechamento", "plot(close)", 63)',
}];

// Associe somente métricas com o mesmo significado e unidade em todos os intervalos.
// Por exemplo, changePct calcula por barra e “% Change - Today” sempre exige um dia.
const canonical:Record<string,string> = {
  symbol:'LAB-0', sector:'LAB-20', price:'LAB-3', volume:'LAB-6',
  open:'LAB-10000', high:'LAB-10001', low:'LAB-10002',
  high52w:'LAB-10201', low52w:'LAB-10202',
};

export const fields:readonly Entry[] = marketFields.map(field => ({
  ...field, kind:'field', status:'available', aliases:field.id==='stageAnalysis' ? ['Stage Analysis'] : field.aliases ?? [],
  mode:field.mode ?? (['symbol','sector','price','previousClose','open','high','low','volume'].includes(field.id) ? 'input' : 'calculated'),
  canonicalId:field.canonicalId ?? canonical[field.id],
  example:'eagle.get(eagle.universe()[0], "' + field.id + '")',
}));

// Estas funções precisam dos callbacks ou do estado da VM e não entram
// na lista de chamadas que atravessam a ponte de dados do worker.
export const panelMethods={
  component:{
    name:'Componente com estado local',signature:'eagle.component(name, render)',type:'Componente JSX',
    description:'Defina o componente no arquivo do painel. Recebe props, children e local, um objeto próprio por nome e key. Use uma key estável e única por instância repetida. Remover a instância descarta seu estado.',
    example:'eagle.component("Contador", ({ local }) => <Eagle.Button onClick={()=>local.n=(local.n??0)+1}>{local.n??0}</Eagle.Button>)',
  },
  'events.on':{
    name:'Receber evento de painel',signature:'eagle.events.on(name, callback)',type:'boolean',
    description:'Em Panel, registre uma função por tópico para receber dados de outros painéis ligados pela mesma bandeira neste dashboard. Até 24 tópicos. Valide o conteúdo recebido e atualize o estado local.',
    example:'eagle.events.on("ativo", data=>{ if (typeof data?.symbol==="string") state.ativo=data.symbol })',
  },
  'events.emit':{
    name:'Enviar evento aos painéis vinculados',signature:'eagle.events.emit(name, data?)',type:'void',
    description:'Em uma interação local, envie uma mensagem JSON transitória de até 4096 caracteres. Se omitir data, o assinante recebe null. Até 8 por interação. A prévia isolada não transmite ao dashboard. Assinantes não podem reenviar a mensagem.',
    example:'() => eagle.events.emit("ativo",{symbol})',
  },
} as const;

export const functions:readonly Entry[] = [
  ...Object.entries({...methods,...integrationMethods,...panelMethods}).map(([method,info]):Entry => ({
    ...info, id:'eagle.'+method, category:'Eagle SDK', kind:'function',
    status:'available', aliases:[method],
  })),
  ...technicals,
];

export const sdkGuide = [
  'Eagle SDK '+version+' está disponível globalmente como eagle e nas props de Panel. As chamadas são síncronas dentro do painel. O Eagle carrega em segundo plano as séries solicitadas ao histórico do gráfico.',
  'Use eagle.universe() para descobrir os símbolos já carregados no período atual. Em //@universe weekly, use os símbolos desse conjunto e as métricas por barra em semanas. A série bars e ta continuam no intervalo do gráfico.',
  'Para milhares de ativos, filtre e classifique com eagle.scan e pagine com offset. Consulte eagle.history apenas para os detalhes da seleção. Para janelas históricas de até 128 séries, use tickers.map(s=>eagle.history(s,{period:"D",limit:60,fields:["date","close"]})) dentro de Panel. Alinhe as datas em comum antes de comparar retornos. Use //@controls none para ocultar os seletores se a lista e o período forem fixos. Apenas os símbolos do gráfico aceitam eagle.chart.setSymbol.',
  'Por execução use até 256 chamadas ao SDK, 1 milhão de caracteres de respostas no total, 128 combinações de ativo e intervalo dentro de 120.000 barras (até 5.000 por série) e 64 séries técnicas. Se uma consulta for grande, reduza limit e use fields. Evite ler o histórico novamente a cada clique quando os dados não mudaram.',
  'Use somente campos disponíveis. Trate null antes de formatar. Não invente símbolos ou valores. Cada filtro exige que todas as suas condições sejam verdadeiras.',
  ...Object.values({...methods,...integrationMethods,...panelMethods}).map(m => m.signature+' → '+m.type+'. '+m.description+' Exemplo '+m.example),
  'Para componentes sem estado use funções JSX comuns. Para estado local independente defina const Contador = eagle.component("Contador", ({local})=><button onClick={()=>local.n=(local.n??0)+1}>{local.n??0}</button>) fora de Panel e use <Contador key="a"/> dentro dele. O estado compartilhado continua em state.',
  'Use alterações de gráfico, storage, alertas e filtros apenas em callbacks, como onClick. Em prévias os efeitos são temporários. Somente instâncias vinculadas compartilham o contexto do dashboard.',
  'Para compartilhar um setor use eagle.filters.get("setor",""), eagle.filters.set("setor",nome) e limpe com eagle.filters.set("setor",null). A opção Todos é um rótulo local.',
  'Use ta no gráfico. Uma fonte pode ser open, high, low, close, volume, hl2, hlc3, ohlc4 ou um array de números e null alinhado a bars. As funções macd e bb retornam três séries.',
  ...technicals.map(t=>t.signature+' · '+t.example),
  'Para incluir um componente no JSX use chaves, por exemplo <section>{ui.card("Ativo",symbol)}</section>. Em séries simples até 200 amostras e em ui.watchlist e ui.ranking até 100 linhas. ui.table aceita 2.000 linhas e 20 colunas, ui.plot 8 séries de 300 pontos, ui.matrix 32×32, ui.treemap 250 itens, ui.calendar 500 eventos, ui.form 24 campos e ui.tabs 16 opções. ui.chart aceita somente título, indicador e janela.',
  ...widgets.map(w=>w.signature+' · '+w.description+' '+w.example),
  nativeGuide,
  ...nativeComponents.map(w=>w.id+' · '+w.description+' '+w.example),
  'Campos de eagle.get e eagle.query. Os marcados como externos exigem valores do fornecedor. As consultas só retornam valores com os insumos necessários no ativo e na data selecionados. Não invente ratings ou dados ausentes.',
  ...fields.map(f => f.id+' ('+f.type+(f.unit?', '+f.unit:'')+(f.mode==='provider'?', externo':'')+') — '+(f.canonicalId ? f.name : f.description)),
].join('\n');
