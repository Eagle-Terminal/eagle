import type { Entry } from './contract.ts';

function chart(key:string, name:string, description:string, example:string):Entry {
  return {
    id:'Eagle.'+key, kind:'component', category:'Eagle Chart SDK', status:'available',
    type:'JSX', aliases:[], signature:'<Eagle.'+key+'>', name, description, example,
  };
}

export const chartComponents:readonly Entry[]=[
  chart('Chart','Gráfico nativo responsivo',
    'Agrupa séries e eixos. Use id estável, settings e editable para escolher os ajustes em ⋯ → Configurações. syncGroup vincula gráficos desta cópia. Eventos opcionais onCrosshairMove, onPointClick, onPointDoubleClick, onPointContextMenu, onRangeSelect, onZoomChange e onSeriesToggle.',
    '<Eagle.Chart id="preco"><Eagle.LineSeries name="Fechamento" data={eagle.history()}/></Eagle.Chart>'),
  chart('PriceAxis','Eixo de preços',
    'Dentro de Eagle.Chart. position aceita left, right, both ou none. scale aceita linear ou log. Para fixar limites informe min e max juntos.',
    '<Eagle.PriceAxis position="right"/>'),
  chart('TimeAxis','Eixo de tempo',
    'Dentro de Eagle.Chart. Escolha position top, bottom ou none. format aceita index, number, minutes (desde meia-noite) e unix (milissegundos UTC).',
    '<Eagle.TimeAxis position="bottom" format="minutes"/>'),
  chart('GammaAxis','Eixo de exposição',
    'Dentro de Eagle.Chart. Escala simétrica independente do tempo. position aceita top, bottom ou none. unit indica a unidade de entrada, M para milhões e B para bilhões. limit é o módulo do extremo na mesma unidade.',
    '<Eagle.GammaAxis position="top" unit="M" limit={5000}/>'),
  chart('LineSeries','Série de linha',
    'Dentro de Eagle.Chart. Use data={bars}, números, pares [tempo, preço] ou objetos {time,value}. Candles usam close e openTime em milissegundos UTC quando disponível. Aceita id, name, color, colors, width, opacity, visible, dash, lastPrice, outline, outlineWidth, dimOpacity, zIndex e animation.',
    '<Eagle.LineSeries id="fechamento" name="Preço" data={[[570,99],[600,103],[630,101]]} lastPrice={{precision:2}}/>'),
  chart('ReferenceLine','Linha de referência',
    'Dentro de Eagle.Chart. Informe value e axis price, time ou gamma. Aceita label, width, color, opacity e dash. Para arrastar, use id e draggable com onReferenceMove no gráfico. O evento entrega referenceId, referenceAxis e referenceValue ao soltar.',
    '<Eagle.ReferenceLine axis="price" value={100} label="Referência" color="accent" dash="dashed"/>'),
  chart('Region','Região de destaque',
    'Dentro de Eagle.Chart. Informe um intervalo [mínimo,máximo] em price, time ou gamma. Combine price com time ou gamma. Aceita label, color e opacity.',
    '<Eagle.Region price={[99,101]} color="info" opacity={0.12}/>'),
  chart('ChartLabel','Etiqueta de gráfico',
    'Dentro de Eagle.Chart. Use price com time ou gamma para posicionar uma etiqueta nas coordenadas dos dados. Aceita text, color e opacity.',
    '<Eagle.ChartLabel time={600} price={103} text="Máxima" color="positive"/>'),
  chart('Drawing','Desenho nas escalas do gráfico',
    'Dentro de Eagle.Chart, points recebe pares [x,preço]. Escolha axis time (padrão) ou gamma e shape line, rect, circle, path, polygon ou text. Aceita zIndex, color, width, opacity e, conforme a forma, fill (cor ou gradiente de 2 a 8 cores), radius, dash, text ou fontSize.',
    '<Eagle.Drawing shape="polygon" points={[[0,99],[1,102],[2,99]]} color="info" fill={["info","accent"]} opacity={0.25} zIndex={-1}/>'),
  chart('ChartTooltip','Dica personalizada do gráfico',
    'Dentro de Eagle.Chart. Use title e showTime opcionais. Cada item de rows recebe series (ID na mesma figura) ou valor próprio em value com label. Combine series com values para exibir uma coluna calculada por observação. Opcionais color, precision e suffix.',
    '<Eagle.ChartTooltip title="Sessão" rows={[{label:"Mercado",value:"Aberto"}]}/>'),
  chart('HorizontalHistogram','Histograma horizontal',
    'Dentro de Eagle.Chart. Use pares [strike, exposição] ou objetos {strike,gex}. Barras negativas e positivas usam lados opostos do zero. Aceita radius em pixels, cores por ponto, contorno e zIndex.',
    '<Eagle.HorizontalHistogram name="Exposição" data={[[99,-65],[101,80],[103,35]]} positiveColor="positive" negativeColor="negative"/>'),
  chart('Markers','Marcadores no tempo ou na exposição',
    'Em Eagle.Chart. Para [tempo,preço] use axis="time". O padrão recebe [strike,exposição]. Aceita shape circle, diamond, square, triangle, triangleDown ou cross. Use size, color, colors, outline e fill="none" para marcadores vazados.',
    '<Eagle.Markers axis="time" name="Sinais" data={[[0,99],[2,102]]} shape="diamond" size={9} colors={["positive","negative"]}/>'),
  chart('Grid','Grade de referência',
    'Dentro de Eagle.Chart. Desenha as linhas da grade com as cores do tema. Use visible={false} para ocultar.',
    '<Eagle.Grid/>'),
  chart('Crosshair','Cursor de precisão',
    'Dentro de Eagle.Chart. Vincula a posição do ponteiro aos eixos. Use visible={false} para ocultar.',
    '<Eagle.Crosshair/>'),
];

export const chartGuide=[
  'Para arrastar referências, coloque onReferenceMove={e=>state.alvo=e.referenceValue} em Eagle.Chart e use <Eagle.ReferenceLine id="alvo" draggable value={state.alvo??100}/>. Em várias linhas separe por e.referenceId. Esc cancela.',
  'Gráficos independentes por padrão. Use o mesmo syncGroup para cursor e zoom temporal no painel. sync={{cursor:true,zoom:false}} sincroniza só o cursor. time:false nas duas pontas usa posição relativa. Desative o destaque da legenda com legendHighlight={false}.',
  'No Eagle.Chart, onCrosshairMove, onPointClick, onPointDoubleClick e onPointContextMenu recebem e.chartId, e.active, e.x, e.y, e.time, e.price, e.cursorTime, e.cursorPrice e e.points com id, name, kind, value e time ou strike. Na saída e.active é false. onRangeSelect recebe timeRange e priceRange ao arrastar com Shift (ou só arrastar se zoom for false). onZoomChange recebe timeRange, priceRange, exposure e reset. onSeriesToggle recebe seriesId e visible. Eventos locais opcionais, sem eco nos gráficos ligados.',
  'Em séries do gráfico, zIndex ordena camadas do fundo para frente. colors recebe uma cor ou null por ponto na ordem de entrada. Em linhas a cor é do segmento que termina no ponto. Use outline, outlineWidth, dimOpacity (0–1) e animation em ms. Eagle.Drawing recebe points em pares [tempo,preço] ou [exposição,preço] se axis="gamma". Para personalizar a dica nativa use Eagle.ChartTooltip com rows={[{series:"idDaSerie",precision:2},{label:"Situação",value:"Aberto"}]}.',
  'Séries aceitam id único, visible controlado pelo autor, opacity e width. Use onSeriesToggle no gráfico para mudar o estado de visible. Em LineSeries, lastPrice={true} ou lastPrice={{label:true,line:true,color:"accent",dash:"dotted",precision:2}} habilita a cotação no eixo e a linha. ReferenceLine, Region e ChartLabel usam coordenadas dos dados.',
  'Eagle Chart SDK · Para gráficos com escalas automáticas use <Eagle.Chart id="preco"><Eagle.LineSeries data={bars.slice(-120)}/></Eagle.Chart> como filho direto de Eagle.Panel. Em linhas e marcadores com axis="time", cada par representa [tempo,preço]. Em histogramas e marcadores padrão use [strike,exposição]. Forneça valores finitos. Filtre ausências sem renumerar o tempo.',
  'Os padrões vêm do perfil do Eagle. O autor pode ajustar settings={{priceAxis:"left",grid:false}} ou usar as tags de eixo dentro de Eagle.Chart. Para dois lados use priceAxis:"both". O leitor ajusta a cópia em ⋯ → Configurações na barra de título. Use editable={["priceAxis","grid"]} para liberar só essas opções ou editable={false} para retirar esse gráfico do menu. Use um id estável por gráfico para separar preferências.',
  'Chaves de settings e editable incluem priceAxis, timeAxis, gammaAxis, scale, grid, crosshair, tooltip, legend, zoom, watermark, fontSize (9 a 18), lineWidth (0.5 a 6), lineColor, positiveColor e negativeColor. Use nomes do tema, theme.* ou #RRGGBB. Eagle.Legend e Eagle.Tooltip sem conteúdo controlam o gráfico. As camadas de Eagle.Chart recebem dados e opções declarativas, sem funções.',
].join('\n');
