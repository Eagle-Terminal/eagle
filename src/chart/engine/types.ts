/** Tipos públicos do motor. Os dados de cada série são alinhados por índice com os tempos do gráfico. */
export type SeriesType =
  | 'candlestick'
  | 'hollowCandles'
  | 'ohlc'
  | 'hlc'
  | 'classicHlc'
  | 'line'
  | 'lineMarkers'
  | 'step'
  | 'area'
  | 'baseline'
  | 'columns'

export const OHLC_TYPES: readonly SeriesType[] = ['candlestick', 'hollowCandles', 'ohlc', 'hlc', 'classicHlc']

export interface OhlcDatum {
  open: number
  high: number
  low: number
  close: number
  /** cor própria da barra (senão alta/baixa pelo fechamento contra a abertura) */
  color?: string
  /** Cor original no hover. null usa as cores do gráfico; undefined mantém a pintura. */
  hoverColor?: string | null
}

/** Valor de linha/área/coluna; `NaN` é um buraco. */
export interface ValueDatum {
  value: number
  color?: string
}

export type Datum = OhlcDatum | ValueDatum

export type LineStyle = 'solid' | 'dashed' | 'dotted'

export interface SeriesOptions {
  badgeName?: string
  upColor: string
  downColor: string
  bodyVisible: boolean
  borderVisible: boolean
  wickVisible: boolean
  borderUpColor: string | null
  borderDownColor: string | null
  wickUpColor: string | null
  wickDownColor: string | null
  previousClose: boolean
  /** linha, colunas e marcadores */
  color: string
  lineWidth: number
  lineStyle: LineStyle
  barThickness: 'regular' | 'thin' | 'ultraThin'
  smoothing: boolean
  glowOpacity: number
  gradientColor: string | null
  topFillEndColor?: string
  bottomFillStartColor?: string
  /** área: degradê do topo para a base; baseline: preenchimento acima e abaixo da base */
  topColor: string
  bottomColor: string
  baseValue: number | 'firstVisible'
  /** Colunas: incluir zero no auto-ajuste (volume sim; preço não). */
  includeZero: boolean
  /** Opacidade das colunas, independente da cor de cada barra. */
  opacity: number
  /** colunas: largura máxima em px (o volume do original para em 5) */
  maxColumnWidth: number
  /** entra no auto-ajuste da escala do painel */
  autoscale: boolean
  /**
   * badge na escala com o último valor visível, na cor da série (médias, RS…); acompanha a ponta da
   * linha ao rolar e com os dados ao vivo, e se empilha com os outros badges do painel
   */
  lastValueBadge: boolean | 'hover'
  /**
   * Linha: com o cursor a até metade do traço + 5 px, a linha inteira ganha 1 px (protótipo nosso;
   * o MarketSurge engrossa a média de 1 para 2 px com o cursor a ~12 px).
   */
  hoverHighlight?: boolean
  /**
   * Desenha antes das velas/barras do painel (atrás delas). Sem a opção, a ordem é a de inclusão,
   * e o adaptador põe a série de preço primeiro: as linhas ficam na frente. Protótipo nosso.
   */
  behindPrice?: boolean
  /** Linha percentual com base no próprio primeiro ponto visível. */
  ownPercentBase?: boolean
  /** Allows derived values at logical indices to the right of the last OHLC bar. */
  projected?: boolean
  /**
   * Escala própria numa coluna à esquerda do painel (Compare › New price scale): séries com o mesmo
   * id dividem a escala; fora do ajuste, do modo e dos badges da escala do painel
   */
  priceScaleId?: string
  /** texto do badge do último valor (padrão: o formato da escala); o volume do original mostra "17M" */
  badgeText?: (value: number) => string
  visible: boolean
}

export type PriceMode = 'linear' | 'log' | 'percent'

export interface PaneOptions {
  /** proporção da altura (o original: RS 90, preço 370, volume 190) */
  ratio: number
  marginTop: number
  marginBottom: number
  marginLimitPx?: number
  /** espaço fixo em px acima da margem de cima */
  marginTopPx: number
  format: 'price' | 'volume'
  precision: number
  /** linha separadora embaixo do painel (a RS Line do original não tem, colada no preço) */
  separatorBelow: boolean
  /** rótulos de preço na escala (a RS Line do original só mostra os badges) */
  axisLabels: boolean
  /** altura mínima ao arrastar o separador, em fração da altura dos painéis (medido: 30% no preço, 5% no volume) */
  minHeight: number
}

/** Rótulo colorido na escala de preço (último preço, cotação, médias…). */
export interface Badge {
  /** Somente o segmento de nome à esquerda; sem bloco de valor na escala. */
  prefixOnly?: boolean
  /** Identificação do indicador; badges de símbolo/sessão não têm este campo. */
  name?: string
  /** Texto curto alinhado à direita, como Symbol só com Name. */
  compact?: boolean
  price: number
  color: string
  /** texto; sem ele, o preço formatado */
  text?: string
  textColor?: string
  /** segmento à esquerda, por cima do gráfico ("Pre", "Post") */
  prefix?: string
  /**
   * preso logo embaixo do badge anterior da lista, sem olhar o próprio preço (a contagem regressiva
   * do candle, embaixo do último preço, como no original)
   */
  attachBelow?: boolean
}
export type IndicatorLabelMode = 'none' | 'name' | 'value' | 'both'

/** Linha horizontal no painel (ex.: o tracejado do último preço). */
export interface PriceLine {
  price: number
  color: string
  style: LineStyle
  width?: number
  /** Inclui este nível no ajuste automático do painel. */
  autoscale?: boolean
  /** Arrastável no gráfico (linha de alerta, 6.10): o gesto avisa pelo evento `lineDrag` com este id. */
  dragId?: string
}

/** Arrasto de uma linha de preço: prévia a cada movimento, um `end` ao soltar e `cancel` se o ponteiro for cancelado. */
export interface LineDragEvent {
  id: string
  /** preço sob o ponteiro, em centavos */
  price: number
  phase: 'move' | 'end' | 'cancel'
}

export interface CrosshairEvent {
  /** índice da barra sob o cursor (pode passar da última, no offset à direita); `null` fora do gráfico */
  index: number | null
  /** painel sob o cursor */
  pane: number | null
  price: number | null
}

/** Geometria depois do layout (pixels CSS do contêiner): para o clone pôr legendas no topo de cada painel. */
export interface LayoutEvent {
  /** `autoScale` da escala da direita: a roda e o arrasto do eixo avisam mesmo sem mudar a geometria (6.10) */
  panes: { top: number; height: number; autoScale: boolean }[]
  /** começo da área do gráfico: a soma das colunas à esquerda (0 sem elas) */
  plotLeft: number
  plotWidth: number
  axisWidth: number
  /**
   * colunas das escalas à esquerda, em px do contêiner (`left` = borda esquerda da coluna), com o Auto
   * e o modo de cada uma: arrastar ou dar duplo clique avisa mesmo sem mudar a geometria
   */
  leftAxes: { pane: number; id: string; left: number; width: number; autoScale: boolean; mode: PriceMode }[]
}

export interface RangeEvent {
  /** índices de dados visíveis */
  from: number
  to: number
  /** na vista padrão do tempo real */
  atLiveEdge: boolean
}

/**
 * Trecho horizontal de `from` a `to` (índices, inclusive) num preço, atrás das séries. Desenha e ajusta a
 * escala como uma série de linha constante no trecho, sem guardar uma entrada por barra (Base Pivots).
 */
export interface Segment {
  from: number
  to: number
  price: number
  color: string
  width: number
  style: LineStyle
  /** entra no ajuste automático quando cruza a faixa visível (padrão: sim) */
  autoscale?: boolean
}

/** Rectangle in bar indices and price units, clipped to the plot. */
export interface PriceBox {
  from: number
  to: number
  low: number
  high: number
  color: string
}

/** Faixa de fundo por intervalo de barras (inclusive), no gráfico todo ou num painel. */
export interface Band {
  from: number
  to: number
  color: string
}

export type MarkerShape = 'circle' | 'cross' | 'triangleUp' | 'triangleDown' | 'diamond' | 'square' | 'none'

/**
 * Marcador numa barra: acima da máxima, abaixo da mínima, no valor da série (pontos da linha de RS)
 * ou no pé do painel (E/D de resultado e dividendo, como no original).
 */
export interface Marker {
  index: number
  position: 'above' | 'below' | 'value' | 'bottom'
  shape: MarkerShape
  color: string
  /** diâmetro em px (padrão 6, o "tamanho 6" dos pontos do ATR% Multiple) */
  size?: number
  text?: string
  textColor?: string
}

/** Texto ancorado numa barra e num preço (índice fracionário vale, inclusive no offset à direita). */
export interface TextLabel {
  index: number
  price: number
  text: string
  color: string
  align?: 'left' | 'center' | 'right'
  /** Encaixa o texto na área horizontal quando o ponto de origem está visível. */
  fitHorizontally?: boolean
  baseline?: 'top' | 'middle' | 'bottom'
  size?: number
  weight?: number
}

export interface TableCell {
  text: string
  color?: string
  background?: string
  weight?: number
  align?: 'left' | 'center' | 'right'
}

/** Tabela fixa num canto do painel (ATR%, faixa de ratings, estatísticas do volume). */
export interface Table {
  /** `top-center`: centrada no topo (faixa de estatísticas do Enhanced Volume) */
  corner: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-right'
  rows: TableCell[][]
  borderColor?: string
  borderWidth?: number
  background?: string
  fontSize?: number
  padding?: number
  /** distância do canto, em px */
  margin?: number
  /** espaço extra na horizontal, do lado do canto (ex.: o "EPS Due" à direita da tabela do ATR%), em px */
  inset?: number
}

/** Ponto de um primitive: tempo (epoch s, como os tempos das barras) e preço. */
export interface Anchor {
  time: number
  price: number
}

export interface PrimitiveEvent {
  type: 'select' | 'change'
  id: string | null
}
