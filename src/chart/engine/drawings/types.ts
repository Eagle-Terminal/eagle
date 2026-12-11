import type { Anchor, LineStyle } from '../types.ts'

/**
 * Ferramentas de desenho da primeira camada (doc 04, "Parte 1"). Os ids são nossos: o original
 * guarda um `type` em cada desenho, mas os valores não foram lidos.
 */
export type ToolId =
  | 'trendline'
  | 'extendedLine'
  | 'ray'
  | 'infoLine'
  | 'horizontalLine'
  | 'horizontalRay'
  | 'verticalLine'
  | 'crossLine'
  | 'parallelChannel'
  | 'flatTopBottom'
  | 'fibChannel'
  | 'fibRetracement'
  | 'rectangle'
  | 'arrow'
  | 'text'
  | 'measure'
  | 'priceRange'
  | 'dateRange'

/** Nível de um canal ou de uma Fibonacci: liga/desliga, valor, cor e texto próprio. */
export interface Level {
  value: number
  color: string
  enabled: boolean
  text?: string
}

export type HAlign = 'left' | 'center' | 'right'
export type VAlign = 'top' | 'middle' | 'bottom'
/** Posição do rótulo de estatísticas e dos rótulos dos ranges ("Top Center"…). */
export type LabelPosition = `${'top' | 'bottom'}${'Left' | 'Center' | 'Right'}`

/** Traço com cor, espessura e estilo (linha do meio do retângulo, diagonal da Fibonacci). */
export interface Stroke {
  enabled: boolean
  color: string
  width: number
  style: LineStyle
}

/**
 * Estilo do desenho. Os nomes seguem o objeto salvo do original quando ele foi lido (doc 02:
 * `lineColor`, `lineWidth`, `extendLeft`, `extendRight`, `leftEnd`, `rightEnd`, `fillEnabled`,
 * `fillOpacity`, `fontSize`, `bold`, `italic`, `underline`); os outros são nossos.
 */
export interface DrawingStyle {
  lineColor: string
  lineWidth: number
  lineStyle: LineStyle
  extendLeft: boolean
  extendRight: boolean
  leftEnd: 'none' | 'arrow'
  rightEnd: 'none' | 'arrow'
  fillEnabled: boolean
  /** cor do preenchimento com alfa (`#RRGGBBAA`) */
  fillColor: string
  /** opacidade das faixas das Fibonacci (0 a 1) */
  fillOpacity: number
  textColor: string
  fontSize: number
  bold: boolean
  italic: boolean
  underline: boolean
  textAlignH: HAlign
  textAlignV: VAlign
  /** caixa do texto (ferramenta Text) */
  backgroundEnabled: boolean
  backgroundColor: string
  borderEnabled: boolean
  borderColor: string
  wrap: boolean
  wrapWidth: number
  /** níveis dos canais e das Fibonacci */
  levels: Level[]
  levelLineWidth: number
  levelLineStyle: LineStyle
  singleColor: boolean
  /** linha do meio do retângulo */
  middleLine: Stroke
  /** diagonal da Fibonacci e linha do Measure */
  trendLine: Stroke
}

export interface DrawingOptions {
  statsPosition: LabelPosition
  showMiddlePoint: boolean
  showPriceLabels: boolean
  showPriceRange: boolean
  showPercentPriceRange: boolean
  showBarsRange: boolean
  showDateTimeRange: boolean
  showDistance: boolean
  showAngle: boolean
  alwaysShowStats: boolean
  /** Horizontal Line/Ray e Cross Line */
  showPriceLabel: boolean
  /** Vertical Line e Cross Line */
  showTimeLabel: boolean
  /** Fibonacci: coeficientes ("Levels"/"Coefficients"), preços, percentuais, texto dos níveis */
  showLevels: boolean
  showPrices: boolean
  showPercents: boolean
  showLevelText: boolean
  labelH: HAlign
  labelV: VAlign
  extendLines: boolean
  reverse: boolean
  /** Price Range e Date Range */
  showPips: boolean
  showVolume: boolean
  middleArrow: boolean
  labelBackground: boolean
  labelPosition: LabelPosition
  /** aba Visibility: timeframes em que o desenho aparece (`null` = todos, "All Timeframes") */
  visibleOn: string[] | null
}

/** Desenho como o motor o vê: tipo, pontos em (tempo, preço), estilo, opções e estados. */
export interface DrawingSpec {
  id: string
  type: ToolId
  points: Anchor[]
  style: DrawingStyle
  options: DrawingOptions
  text: string
  locked: boolean
  hidden: boolean
}

/** Barra para o ímã e as estatísticas (volume para o Date Range). */
export interface BarInfo {
  open: number
  high: number
  low: number
  close: number
  volume?: number
}
