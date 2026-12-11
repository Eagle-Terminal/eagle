import type { DrawingOptions, DrawingStyle, Level, ToolId } from './types.ts'

/**
 * As 18 ferramentas da primeira camada, com os padrões de fábrica lidos no workspace "lab" do
 * original (doc 04, "Parte 1"): cliques, cor, espessura, extensão, estatísticas e níveis.
 */
export interface ToolDef {
  id: ToolId
  /** nome do catálogo (paleta, Drawings Tree) */
  name: string
  /** cliques para criar: 1 (linhas horizontais/verticais, texto), 2 ou 3 (canais, Flat Top/Bottom) */
  clicks: 1 | 2 | 3
  style: Partial<DrawingStyle>
  options: Partial<DrawingOptions>
}

const BLUE = '#2962FF'

/** Níveis das Fibonacci (Retracement e Channel), na ordem e com as cores do diálogo do original. */
export const FIB_LEVELS: Level[] = [
  [0, '#808080', true],
  [0.236, '#F23645', true],
  [0.382, '#FF9800', true],
  [0.5, '#4CAF50', true],
  [0.618, '#089981', true],
  [0.786, '#00BCD4', true],
  [1, '#808080', true],
  [1.618, '#2962FF', true],
  [2.618, '#F23645', true],
  [3.618, '#9C27B0', true],
  [4.236, '#E91E63', true],
  [1.272, '#FF9800', false],
  [1.414, '#F23645', false],
  [2.272, '#FF9800', false],
  [2.414, '#4CAF50', false],
  [2, '#089981', false],
  [3, '#00BCD4', false],
  [3.272, '#808080', false],
  [3.414, '#2962FF', false],
  [4, '#F23645', false],
  [4.272, '#9C27B0', false],
  [4.414, '#E91E63', false],
  [4.618, '#FF9800', false],
  [4.764, '#089981', false],
].map(([value, color, enabled]) => ({ value: value as number, color: color as string, enabled: enabled as boolean }))

/** Níveis do Parallel Channel: −0.25 a 1.25 de quarto em quarto, ligados 0, 0.5 (tracejado) e 1. */
export const CHANNEL_LEVELS: Level[] = [-0.25, 0, 0.25, 0.5, 0.75, 1, 1.25].map((value) => ({
  value,
  color: BLUE,
  enabled: value === 0 || value === 0.5 || value === 1,
}))

export const BASE_STYLE: DrawingStyle = {
  lineColor: BLUE,
  lineWidth: 2,
  lineStyle: 'solid',
  extendLeft: false,
  extendRight: false,
  leftEnd: 'none',
  rightEnd: 'none',
  fillEnabled: false,
  fillColor: '#2962FF1A',
  fillOpacity: 0.2,
  textColor: BLUE,
  fontSize: 14,
  bold: false,
  italic: false,
  underline: false,
  textAlignH: 'center',
  textAlignV: 'bottom',
  backgroundEnabled: false,
  backgroundColor: '#00000000',
  borderEnabled: false,
  borderColor: '#787B86',
  wrap: false,
  wrapWidth: 200,
  levels: [],
  levelLineWidth: 2,
  levelLineStyle: 'solid',
  singleColor: false,
  middleLine: { enabled: false, color: BLUE, width: 1, style: 'solid' },
  trendLine: { enabled: false, color: '#808080', width: 2, style: 'dashed' },
}

export const BASE_OPTIONS: DrawingOptions = {
  statsPosition: 'topLeft',
  showMiddlePoint: false,
  showPriceLabels: false,
  showPriceRange: false,
  showPercentPriceRange: false,
  showBarsRange: false,
  showDateTimeRange: false,
  showDistance: false,
  showAngle: false,
  alwaysShowStats: false,
  showPriceLabel: false,
  showTimeLabel: false,
  showLevels: true,
  showPrices: true,
  showPercents: false,
  showLevelText: true,
  labelH: 'left',
  labelV: 'bottom',
  extendLines: false,
  reverse: false,
  showPips: true,
  showVolume: true,
  middleArrow: true,
  labelBackground: true,
  labelPosition: 'topCenter',
  visibleOn: null,
}

const TREND_STATS: Partial<DrawingOptions> = { statsPosition: 'topCenter', showBarsRange: true, showDateTimeRange: true, alwaysShowStats: true }

export const TOOLS: Record<ToolId, ToolDef> = {
  trendline: { id: 'trendline', name: 'Trendline', clicks: 2, style: {}, options: TREND_STATS },
  extendedLine: { id: 'extendedLine', name: 'Extended Line', clicks: 2, style: { extendLeft: true, extendRight: true }, options: {} },
  // o Ray do original sai como segmento ("Don't extend", mesmo depois do Apply defaults)
  ray: { id: 'ray', name: 'Ray', clicks: 2, style: {}, options: {} },
  infoLine: {
    id: 'infoLine',
    name: 'Info Line',
    clicks: 2,
    style: {},
    options: { ...TREND_STATS, showPriceRange: true, showPercentPriceRange: true, showDistance: true, showAngle: true },
  },
  horizontalLine: { id: 'horizontalLine', name: 'Horizontal Line', clicks: 1, style: { fontSize: 12, textAlignV: 'middle' }, options: { showPriceLabel: true } },
  horizontalRay: { id: 'horizontalRay', name: 'Horizontal Ray', clicks: 1, style: { fontSize: 12, textAlignV: 'middle' }, options: { showPriceLabel: true } },
  verticalLine: { id: 'verticalLine', name: 'Vertical Line', clicks: 1, style: {}, options: { showTimeLabel: true } },
  crossLine: { id: 'crossLine', name: 'Cross Line', clicks: 1, style: {}, options: { showPriceLabel: true, showTimeLabel: true } },
  parallelChannel: {
    id: 'parallelChannel',
    name: 'Parallel Channel',
    clicks: 3,
    style: { lineWidth: 1, fillEnabled: true, fillColor: '#2962FF1A', levels: CHANNEL_LEVELS },
    options: {},
  },
  flatTopBottom: { id: 'flatTopBottom', name: 'Flat Top Bottom', clicks: 3, style: { lineWidth: 1, fillEnabled: true, fillColor: '#2962FF1A' }, options: {} },
  fibChannel: {
    id: 'fibChannel',
    name: 'Fib Channel',
    clicks: 3,
    style: { fillEnabled: true, fillColor: '#2962FF', fillOpacity: 0.2, levels: FIB_LEVELS, levelLineWidth: 2, fontSize: 12 },
    options: { labelV: 'top' },
  },
  fibRetracement: {
    id: 'fibRetracement',
    name: 'Fibonacci Retracement',
    clicks: 2,
    style: { lineColor: '#808080', fillEnabled: true, fillOpacity: 0.2, levels: FIB_LEVELS, fontSize: 12, trendLine: { enabled: true, color: '#808080', width: 2, style: 'dashed' } },
    options: {},
  },
  rectangle: { id: 'rectangle', name: 'Rectangle', clicks: 2, style: { lineWidth: 1, fillEnabled: true, fillColor: '#2962FF1A' }, options: {} },
  arrow: { id: 'arrow', name: 'Arrow', clicks: 2, style: { rightEnd: 'arrow' }, options: {} },
  text: {
    id: 'text',
    name: 'Text',
    clicks: 1,
    style: { lineColor: '#5B85BF4D', textColor: BLUE, fontSize: 14, textAlignH: 'left', textAlignV: 'top' },
    options: {},
  },
  measure: { id: 'measure', name: 'Measure', clicks: 2, style: {}, options: {} },
  priceRange: {
    id: 'priceRange',
    name: 'Price Range',
    clicks: 2,
    style: { fillEnabled: true, fillColor: '#2962FF0F' },
    options: { showPriceRange: true, showPercentPriceRange: true, showPips: true },
  },
  dateRange: {
    id: 'dateRange',
    name: 'Date Range',
    clicks: 2,
    style: { fillEnabled: true, fillColor: '#2962FF0F' },
    options: { showBarsRange: true, showDateTimeRange: true, showVolume: true },
  },
}

export const TOOL_IDS = Object.keys(TOOLS) as ToolId[]

/** Estilo e opções de fábrica de uma ferramenta (cópias novas: os níveis podem ser editados). */
export function toolDefaults(id: ToolId): { style: DrawingStyle; options: DrawingOptions } {
  const t = TOOLS[id]
  const style: DrawingStyle = structuredClone({ ...BASE_STYLE, ...t.style })
  return { style, options: { ...BASE_OPTIONS, ...t.options } }
}
