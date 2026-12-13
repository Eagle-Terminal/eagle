import { MARKET_NEGATIVE, MARKET_POSITIVE } from '../appearance.ts';
import type { StudyField } from './technicalCatalog.ts';

const color = (key: string, label: string, initial: string) => ({ key, label, initial, type: 'color' as const });
const flag = (key: string, label: string, initial: boolean) => ({ key, label, initial, type: 'checkbox' as const });
const select = (key: string, label: string, initial: string, options: readonly string[]) => ({ key, label, initial, options, type: 'select' as const });
const number = (key: string, label: string, initial: number, min: number, max: number): Exclude<StudyField, { type: 'datetime' }> =>
  ({ key, label, initial, min, max, step: 1, type: 'number' });
const lineStyles = ['solid', 'dashed', 'dotted'] as const;
const PRICE_SOURCES = ['Close', 'Open', 'High', 'Low', '(H + L) / 2', '(H + L + C) / 3', '(O + H + L + C) / 4'] as const;
const BAR_THICKNESS = ['Regular', 'Thin', 'Ultra thin'] as const;
const WATERMARK_FIELDS = ['None', 'Sector', 'Industry', 'Exchange', 'Type'] as const;
export const EVENT_KINDS = ['Earnings', 'Dividends', 'Splits', 'Catalysts', 'EPS Due'] as const;
export const CHART_NAVIGATION_VISIBILITY = ['On hover', 'Always', 'Never'] as const;
export const DEFAULT_CHART_TIMEZONE = 'America/New_York';
const timezoneOptions = [
  'Local', DEFAULT_CHART_TIMEZONE, 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto',
  'America/Sao_Paulo', 'Europe/Lisbon', 'Europe/London', 'Europe/Berlin', 'Europe/Paris', 'Europe/Zurich', 'Europe/Moscow',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul',
  'Australia/Sydney', 'Pacific/Auckland', 'UTC',
] as const;

export function chartTimezone(value?: string | number | boolean) {
  return value === 'Local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : String(value ?? DEFAULT_CHART_TIMEZONE);
}
export function chartClock24(value?: string | number | boolean) {
  return value === '24h' || value === 'Auto' && Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 === false;
}

export const watermarkPlacements = {
  'Top left': { x: 5, y: 8, alignment: 'left' },
  'Top center': { x: 50, y: 8, alignment: 'center' },
  'Top right': { x: 95, y: 8, alignment: 'right' },
  Center: { x: 50, y: 50, alignment: 'center' },
  'Bottom left': { x: 5, y: 91, alignment: 'left' },
  'Bottom center': { x: 50, y: 91, alignment: 'center' },
  'Bottom right': { x: 95, y: 91, alignment: 'right' },
} as const;

// A organizacao das secoes segue o Lab. Na aba Chart: o estilo do tipo de grafico escolhido,
// depois os estilos do grafico, as escalas, as margens e o horario estendido. Na aba Display:
// Display, Data Box, Localizacao, Sync e a marca d'agua, nessa ordem.
// `apply` marca a secao que o botao de copiar leva para os outros graficos do dashboard.
export const CHART_APPEARANCE_GROUPS = [
  { title: 'Candle styling', tab: 'Chart', apply: 'styling', types: ['candlestick', 'hollowCandles', 'heikinAshi'], fields: [
    flag('previousClose', 'Color bars based on previous close', false), flag('body', 'Body', true), flag('border', 'Borders', true), flag('wick', 'Wick', true),
    color('borderUp', 'Up border', MARKET_POSITIVE), color('borderDown', 'Down border', MARKET_NEGATIVE),
    color('wickUp', 'Up wick', MARKET_POSITIVE), color('wickDown', 'Down wick', MARKET_NEGATIVE),
  ]},
  { title: 'Bar styling', tab: 'Chart', apply: 'styling', types: ['classicHlc', 'ohlc', 'hlc'], fields: [
    flag('previousClose', 'Color bars based on previous close', false), select('barThickness', 'Bar thickness', 'Regular', BAR_THICKNESS),
    color('barUp', 'Bars', MARKET_POSITIVE), color('barDown', 'Down bar color', MARKET_NEGATIVE),
  ]},
  { title: 'Line styling', tab: 'Chart', apply: 'styling', types: ['line'], fields: [
    color('priceStrokeColor', 'Line color', MARKET_POSITIVE),
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
    flag('priceSmoothing', 'Smoothing', false), flag('priceGlow', 'Glow', false), number('priceGlowOpacity', 'Glow opacity (%)', 25, 0, 100),
  ]},
  { title: 'Line with markers styling', tab: 'Chart', apply: 'styling', types: ['lineMarkers'], fields: [
    select('priceSource', 'Price source', 'Close', PRICE_SOURCES), color('priceStrokeColor', 'Line color', MARKET_POSITIVE),
    select('priceColorType', 'Color type', 'Solid', ['Solid', 'Gradient']), color('priceGradientColor', 'Gradient second color', '#00bce5'),
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
  ]},
  { title: 'Step line styling', tab: 'Chart', apply: 'styling', types: ['step'], fields: [
    select('priceSource', 'Price source', 'Close', PRICE_SOURCES), color('priceStrokeColor', 'Line color', MARKET_POSITIVE),
    select('priceColorType', 'Color type', 'Solid', ['Solid', 'Gradient']), color('priceGradientColor', 'Gradient second color', '#00bce5'),
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
  ]},
  { title: 'Area styling', tab: 'Chart', apply: 'styling', types: ['area'], fields: [
    color('priceStrokeColor', 'Line color', MARKET_POSITIVE),
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
    flag('priceSmoothing', 'Smoothing', false), flag('priceGlow', 'Glow', false), number('priceGlowOpacity', 'Glow opacity (%)', 25, 0, 100),
    color('areaFillTop', 'Fill top', MARKET_POSITIVE), color('areaFillBottom', 'Fill bottom', MARKET_POSITIVE),
    number('areaOpacity', 'Gradient opacity (%)', 28, 0, 100),
  ]},
  { title: 'Baseline styling', tab: 'Chart', apply: 'styling', types: ['baseline'], fields: [
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
    color('baselineTopLine', 'Top line', MARKET_POSITIVE), color('baselineTopFill', 'Top fill', MARKET_POSITIVE),
    color('baselineTopFillEnd', 'Top fill end', MARKET_POSITIVE), color('baselineBottomFillStart', 'Bottom fill start', MARKET_NEGATIVE),
    color('baselineBottomFill', 'Bottom fill', MARKET_NEGATIVE), color('baselineBottomLine', 'Bottom line', MARKET_NEGATIVE),
  ]},
  { title: 'Columns styling', tab: 'Chart', apply: 'styling', types: ['columns'], fields: [
    select('columnSource', 'Price source', 'Close', PRICE_SOURCES), flag('previousClose', 'Color bars based on previous close', false),
    color('columnUp', 'Columns', MARKET_POSITIVE), color('columnDown', 'Down color', MARKET_NEGATIVE),
  ]},
  { title: 'Chart styles', tab: 'Chart', apply: 'chartStyles', fields: [
    color('measurementBackground', 'Measurement Tool Background', '#333333'), color('measurementText', 'Measurement Tool Text', '#eaeaea'),
    select('gridMode', 'Grid Lines', 'grid', ['grid', 'vertical', 'horizontal', 'calendar', 'periods', 'none']),
    color('gridColor', 'Grid Lines color', '#222222'),
    select('horizontalStyle', 'Horizontal Lines', 'dotted', lineStyles), select('verticalStyle', 'Vertical Lines', 'dotted', lineStyles),
    select('calendarStyle', 'Calendar Line Style', 'default', ['default', ...lineStyles]),
    color('calendarVerticalColor', 'Calendar vertical color', '#676767'), number('calendarVerticalOpacity', 'Vertical Lines', 50, 0, 100),
    color('calendarHorizontalColor', 'Calendar horizontal color', '#676767'), number('calendarHorizontalOpacity', 'Horizontal Lines', 40, 0, 100),
    color('calendarQuarterColor', 'Calendar quarter color', '#676767'), number('calendarQuarterOpacity', 'Quarter Lines', 65, 0, 100),
    select('crosshairMode', 'Crosshair', 'normal', ['normal', 'magnet', 'magnetOhlc', 'hidden']),
    select('crosshairStyle', 'Crosshair Style', 'solid', lineStyles), color('crosshairColor', 'Crosshair color', '#a2a2a2'),
    flag('sessionBreaks', 'Session breaks', false),
  ]},
  { title: 'Scales', tab: 'Chart', apply: 'scales', fields: [
    select('scaleFont', 'Font Size', '11', ['10', '11', '12', '13', '14']), color('scaleColor', 'Font color', '#a2a2a2'),
    flag('symbolName', 'Symbol name on scale', false), flag('symbolValue', 'Last price label', false), flag('symbolLine', 'Last price line', false),
    select('indicatorLabels', 'Indicator labels', 'value', ['none', 'name', 'value', 'both']),
    flag('allowOverlap', 'Overlapping labels', false), flag('countdown', 'Countdown', false),
    flag('keepOffset', 'Keep Candle Offset on Symbol Change', false),
    flag('customSymbolColor', 'Use custom price line color', false), color('symbolColor', 'Symbol line color', '#858585'),
    number('symbolWidth', 'Symbol line width', 1, 1, 4), select('symbolStyle', 'Symbol line style', 'dotted', lineStyles),
  ]},
  { title: 'Margins', tab: 'Chart', apply: 'margins', fields: [
    number('topMargin', 'Top (%)', 14, 0, 80), number('bottomMargin', 'Bottom (%)', 10, 0, 80),
    number('rightMargin', 'Right (bars)', 3, 0, 100),
  ]},
  { title: 'Extended hours', tab: 'Chart', apply: 'extended', fields: [
    select('session', 'Session', 'Regular', ['Regular', 'Extended']),
    flag('shadeExtended', 'Pre/post market hours background', true),
    color('preMarket', 'Pre market color', '#495e85'), color('postMarket', 'Post market color', '#896144'),
    select('extendedLabels', 'Pre/post market', 'Off', ['Off', 'Value', 'Value and line']),
  ]},
  { title: 'Display', tab: 'Display', apply: 'display', fields: [
    select('theme', 'Theme', 'Eagle Dark', ['Eagle Dark', 'Light', 'Custom']),
    // Os cinco eventos aparecem numa linha so, "Events", que abre o menu com eles, como no Lab.
    flag('eventEarnings', 'Earnings', false), flag('eventDividends', 'Dividends', false), flag('eventSplits', 'Splits', false),
    flag('eventCatalysts', 'Catalysts', false), flag('eventEpsDue', 'EPS Due', false),
    select('displaySize', 'Size', 'M', ['S', 'M', 'L', 'XL']),
    select('navigationVisibility', 'Navigation bar', CHART_NAVIGATION_VISIBILITY[0], CHART_NAVIGATION_VISIBILITY),
    flag('dataBox', 'Hover data box', false),
  ]},
  { title: 'Localization', tab: 'Display', apply: 'localization', fields: [
    select('timezone', 'Timezone', DEFAULT_CHART_TIMEZONE, timezoneOptions),
    select('hourFormat', 'Hour format', '12h', ['Auto', '12h', '24h']),
  ]},
  // Os nomes e a ordem sao os do Lab; Placement entra antes de Alignment, no Settings.
  { title: 'Watermark', tab: 'Display', apply: 'watermark', fields: [
    flag('watermark', 'Enabled', false), flag('watermarkSymbol', 'Show Symbol', true),
    flag('watermarkTimeframe', 'Show Timeframe', false),
    flag('watermarkCompanyName', 'Company Name', false), flag('watermarkDescription', 'Company Description', false),
    select('watermarkField1', 'Field 1', 'None', WATERMARK_FIELDS), select('watermarkField2', 'Field 2', 'None', WATERMARK_FIELDS),
    select('watermarkAlign', 'Alignment', 'center', ['left', 'center', 'right']),
    color('watermarkColor', 'Color', '#858585'),
    number('watermarkSize', 'Size', 26, 10, 72),
    number('watermarkX', 'X Position', 50, 0, 100), number('watermarkY', 'Y Position', 38, 0, 100),
  ]},
  // Seções que o Lab não tem; ficam no fim para não quebrar a ordem dele.
  { title: 'Indicator legend', tab: 'Display', fields: [
    select('legendLayout', 'Legend layout', 'Side by side', ['Side by side', 'Stacked']),
  ]},
  { title: 'OHLC legend', tab: 'Display', fields: [
    flag('dataSymbol', 'Symbol and data source', true), flag('dataTimeframe', 'Timeframe', true), flag('dataDate', 'Date', false),
    flag('dataOpen', 'Open', true), flag('dataHigh', 'High', true), flag('dataLow', 'Low', true), flag('dataClose', 'Close', true),
    flag('dataVolume', 'Volume', true), flag('dataDollarVolume', 'Dollar volume', false), flag('dataChange', 'Price change', false), flag('dataChangePct', 'Price change %', false),
  ]},
] as const;

// Grupos marcados com `types` so aparecem no tipo de grafico correspondente.
export const appearanceGroupTypes = (group: { title: string }): readonly string[] | undefined =>
  (group as { types?: readonly string[] }).types;

// Secoes que o botao de copiar leva para os outros graficos do dashboard, como o Apply do Lab.
const APPLY_SECTIONS = ['styling', 'chartStyles', 'scales', 'margins', 'extended', 'display', 'localization', 'watermark'] as const;
export type ApplySection = typeof APPLY_SECTIONS[number];
export const appearanceGroupApply = (group: { title: string }): ApplySection | undefined =>
  (group as { apply?: ApplySection }).apply;
export const isApplySection = (value: unknown): value is ApplySection =>
  APPLY_SECTIONS.includes(value as ApplySection);

/** Campos de `advanced` que a secao copia. */
export function applySectionKeys(section: ApplySection): string[] {
  return CHART_APPEARANCE_GROUPS.filter(group => appearanceGroupApply(group) === section).flatMap(group => group.fields.map(field => field.key));
}
/** Campos de topo da aparencia que acompanham a secao, por nao morarem em `advanced`. */
export const APPLY_TOP_KEYS: Partial<Record<ApplySection, readonly string[]>> = {
  styling: ['up', 'down'], chartStyles: ['background', 'grid', 'crosshair'], scales: ['scale'],
};

export function resetAppearanceTab(value: AdvancedAppearance | undefined, tab: 'Chart' | 'Display') {
  const keys = new Set(CHART_APPEARANCE_GROUPS.filter(group => group.tab === tab).flatMap(group => group.fields.map(field => field.key)));
  return Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => !keys.has(key)));
}

export const DATA_BOX_FIELDS = ['Open', 'High', 'Low', 'Close', 'Volume', 'Change', 'Change %', 'Close Range'] as const;
export type DataBoxField = typeof DATA_BOX_FIELDS[number];
export type DataBoxSettings = { field: DataBoxField; show: boolean }[];

export const defaultDataBox = (): DataBoxSettings => DATA_BOX_FIELDS.map(field => ({ field, show: true }));
export function resolveDataBox(value?: DataBoxSettings): DataBoxSettings {
  if (!value) return defaultDataBox();
  return value.some(item => item.field === 'Close Range') ? value : [...value, { field: 'Close Range', show: true }];
}

export function validDataBox(value?: DataBoxSettings) {
  return value === undefined || Array.isArray(value) &&
    (value.length === DATA_BOX_FIELDS.length || value.length === DATA_BOX_FIELDS.length - 1 && !value.some(item => item?.field === 'Close Range')) &&
    value.every(item => item && DATA_BOX_FIELDS.includes(item.field) && typeof item.show === 'boolean') &&
    new Set(value.map(item => item.field)).size === value.length;
}

export type AdvancedAppearance = Record<string, boolean | string | number>;
const fields = CHART_APPEARANCE_GROUPS.flatMap(group => group.fields);

export function validAdvancedAppearance(value?: AdvancedAppearance) {
  if (value === undefined) return true;
  return !!value && !Array.isArray(value) && typeof value === 'object' && Object.entries(value).every(([key, val]) => {
    const field = fields.find(item => item.key === key);
    if (!field) return false;
    switch (field.type) {
      case 'checkbox': return typeof val === 'boolean';
      case 'color': return typeof val === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(val);
      // Numero tambem serve: o Font Size ja foi campo numerico, e o que esta salvo tem de continuar valendo.
      case 'select': return field.options.includes(String(val));
      case 'number': return typeof val === 'number' && Number.isInteger(val) && val >= field.min && val <= field.max;
    }
  });
}
