import type { StudyField } from './technicalCatalog.ts';

const color = (key: string, label: string, initial: string) => ({ key, label, initial, type: 'color' as const });
const flag = (key: string, label: string, initial: boolean) => ({ key, label, initial, type: 'checkbox' as const });
const select = (key: string, label: string, initial: string, options: readonly string[]) => ({ key, label, initial, options, type: 'select' as const });
const number = (key: string, label: string, initial: number, min: number, max: number): Exclude<StudyField, { type: 'datetime' }> =>
  ({ key, label, initial, min, max, step: 1, type: 'number' });
const lineStyles = ['solid', 'dashed', 'dotted'] as const;
export const PRICE_SOURCES = ['Close', 'Open', 'High', 'Low', '(H + L) / 2', '(H + L + C) / 3', '(O + H + L + C) / 4'] as const;
export const BAR_THICKNESS = ['Regular', 'Thin', 'Ultra thin'] as const;
export const WATERMARK_FIELDS = ['None', 'Sector', 'Industry', 'Type'] as const;
export const EVENT_KINDS = ['Earnings', 'Dividends', 'Splits', 'Catalysts', 'EPS Due'] as const;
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

export const CHART_APPEARANCE_GROUPS = [
  { title: 'Candle styling', tab: 'Chart', fields: [
    flag('previousClose', 'Color by previous close', false), flag('body', 'Body', true), flag('border', 'Borders', true), flag('wick', 'Wicks', true),
    color('borderUp', 'Up border', '#86edaa'), color('borderDown', 'Down border', '#ff989c'),
    color('wickUp', 'Up wick', '#86edaa'), color('wickDown', 'Down wick', '#ff989c'),
  ]},
  { title: 'Bar styling', tab: 'Chart', fields: [
    color('barUp', 'Up bar color', '#86edaa'), color('barDown', 'Down bar color', '#ff989c'),
  ]},
  { title: 'Line styling', tab: 'Chart', fields: [
    color('priceStrokeColor', 'Line color', '#86edaa'),
    number('priceStrokeWidth', 'Line width', 2, 1, 5), select('priceStrokeStyle', 'Line style', 'solid', lineStyles),
  ]},
  // Estilo proprio de cada tipo de grafico, como no Lab: a secao troca junto com o tipo escolhido.
  { title: 'Line glow', tab: 'Chart', types: ['line', 'area'], fields: [
    flag('priceSmoothing', 'Smoothing', false), flag('priceGlow', 'Glow', false),
    number('priceGlowOpacity', 'Glow opacity (%)', 25, 0, 100),
  ]},
  { title: 'Area fill', tab: 'Chart', types: ['area'], fields: [
    color('areaFillTop', 'Fill top', '#86edaa'), color('areaFillBottom', 'Fill bottom', '#86edaa'),
    number('areaOpacity', 'Gradient opacity (%)', 28, 0, 100),
  ]},
  { title: 'Gradient line', tab: 'Chart', types: ['lineMarkers', 'step'], fields: [
    select('priceSource', 'Price source', 'Close', PRICE_SOURCES),
    select('priceColorType', 'Color type', 'Solid', ['Solid', 'Gradient']),
    color('priceGradientColor', 'Gradient second color', '#00bce5'),
  ]},
  { title: 'Baseline styling', tab: 'Chart', types: ['baseline'], fields: [
    color('baselineTopLine', 'Top line', '#86edaa'), color('baselineTopFill', 'Top fill', '#86edaa'),
    color('baselineTopFillEnd', 'Top fill end', '#86edaa'), color('baselineBottomFillStart', 'Bottom fill start', '#ff989c'),
    color('baselineBottomFill', 'Bottom fill', '#ff989c'), color('baselineBottomLine', 'Bottom line', '#ff989c'),
  ]},
  { title: 'Column styling', tab: 'Chart', types: ['columns'], fields: [
    select('columnSource', 'Price source', 'Close', PRICE_SOURCES),
    color('columnUp', 'Up color', '#86edaa'), color('columnDown', 'Down color', '#ff989c'),
  ]},
  { title: 'Bar thickness', tab: 'Chart', types: ['classicHlc', 'ohlc', 'hlc'], fields: [
    select('barThickness', 'Bar thickness', 'Regular', BAR_THICKNESS),
  ]},
  { title: 'Sessions', tab: 'Chart', fields: [
    select('session', 'Intraday session', 'Regular', ['Regular', 'Extended']),
    flag('sessionBreaks', 'Session breaks', false),
    select('extendedLabels', 'Pre/post price labels', 'Off', ['Off', 'Value', 'Value and line']),
    flag('shadeExtended', 'Shade extended hours', true),
    color('preMarket', 'Pre-market color', '#495e85'), color('postMarket', 'Post-market color', '#896144'),
  ]},
  { title: 'Grid and crosshair', tab: 'Chart', fields: [
    select('gridMode', 'Grid lines', 'grid', ['grid', 'vertical', 'horizontal', 'calendar', 'none']),
    color('gridColor', 'Grid color', '#222222'), select('horizontalStyle', 'Horizontal lines', 'dotted', lineStyles),
    select('verticalStyle', 'Vertical lines', 'dotted', lineStyles),
    select('crosshairMode', 'Crosshair', 'normal', ['normal', 'magnet', 'magnetOhlc', 'hidden']),
    select('crosshairStyle', 'Crosshair style', 'solid', lineStyles), color('crosshairColor', 'Crosshair color', '#a2a2a2'),
    color('measurementBackground', 'Measurement background', '#333333'), color('measurementText', 'Measurement text', '#eaeaea'),
  ]},
  { title: 'Calendar grid', tab: 'Chart', fields: [
    select('calendarStyle', 'Calendar line style', 'default', ['default', ...lineStyles]),
    color('calendarVerticalColor', 'Calendar vertical color', '#676767'), number('calendarVerticalOpacity', 'Calendar vertical opacity (%)', 50, 0, 100),
    color('calendarHorizontalColor', 'Calendar horizontal color', '#676767'), number('calendarHorizontalOpacity', 'Calendar horizontal opacity (%)', 40, 0, 100),
    color('calendarQuarterColor', 'Calendar quarter color', '#676767'), number('calendarQuarterOpacity', 'Calendar quarter opacity (%)', 65, 0, 100),
  ]},
  { title: 'Scales and price line', tab: 'Chart', fields: [
    number('scaleFont', 'Scale font size', 11, 10, 14), color('scaleColor', 'Scale text', '#a2a2a2'),
    select('indicatorLabels', 'Indicator labels', 'value', ['none', 'name', 'value', 'both']),
    flag('allowOverlap', 'Allow overlapping labels', false), flag('countdown', 'Countdown to bar close', false),
    flag('symbolName', 'Symbol name on scale', false), flag('customSymbolColor', 'Use custom price line color', false),
    color('symbolColor', 'Last price color', '#858585'),
    flag('symbolValue', 'Last price label', false), flag('symbolLine', 'Last price line', false),
    number('symbolWidth', 'Price line width', 1, 1, 4), select('symbolStyle', 'Price line style', 'dotted', lineStyles),
  ]},
  { title: 'Margins and navigation', tab: 'Chart', fields: [
    number('topMargin', 'Top margin (%)', 14, 0, 80), number('bottomMargin', 'Bottom margin (%)', 10, 0, 80),
    number('rightMargin', 'Right margin (bars)', 3, 0, 100), flag('keepOffset', 'Keep candle offset on symbol change', false),
  ]},
  { title: 'Display', tab: 'Display', fields: [
    select('theme', 'Theme', 'Eagle Dark', ['Eagle Dark', 'Light', 'Custom']),
    select('displaySize', 'Display size', 'M', ['S', 'M', 'L', 'XL']),
    flag('dataBox', 'Hover data box', false),
  ]},
  { title: 'Localization', tab: 'Display', fields: [
    select('timezone', 'Time zone (intraday)', DEFAULT_CHART_TIMEZONE, timezoneOptions),
    select('hourFormat', 'Hour format', '12h', ['Auto', '12h', '24h']),
  ]},
  { title: 'Watermark', tab: 'Display', fields: [
    flag('watermark', 'Show watermark', false), flag('watermarkSymbol', 'Show symbol', true),
    flag('watermarkTimeframe', 'Show timeframe', false),
    flag('watermarkCompanyName', 'Show company name', false), flag('watermarkDescription', 'Show company description', false),
    select('watermarkField1', 'Field 1', 'None', WATERMARK_FIELDS), select('watermarkField2', 'Field 2', 'None', WATERMARK_FIELDS),
    color('watermarkColor', 'Watermark color', '#858585'),
    select('watermarkAlign', 'Watermark alignment', 'center', ['left', 'center', 'right']),
    number('watermarkX', 'Watermark X (%)', 50, 0, 100), number('watermarkY', 'Watermark Y (%)', 38, 0, 100),
    number('watermarkSize', 'Watermark size', 26, 10, 72),
  ]},
  { title: 'Indicator legend', tab: 'Display', fields: [
    select('legendLayout', 'Legend layout', 'Side by side', ['Side by side', 'Stacked']),
  ]},
  { title: 'Events', tab: 'Display', fields: [
    flag('eventEarnings', 'Earnings', false), flag('eventDividends', 'Dividends', false), flag('eventSplits', 'Splits', false),
    flag('eventCatalysts', 'Catalysts', false), flag('eventEpsDue', 'EPS Due', false),
  ]},
  { title: 'OHLC legend', tab: 'Display', fields: [
    flag('dataSymbol', 'Symbol and data source', true), flag('dataTimeframe', 'Timeframe', true), flag('dataDate', 'Date', false),
    flag('dataOpen', 'Open', true), flag('dataHigh', 'High', true), flag('dataLow', 'Low', true), flag('dataClose', 'Close', true),
    flag('dataVolume', 'Volume', true), flag('dataDollarVolume', 'Dollar volume', false), flag('dataChange', 'Price change', false), flag('dataChangePct', 'Price change (%)', false),
  ]},
] as const;

// Grupos marcados com `types` so aparecem no tipo de grafico correspondente.
export const appearanceGroupTypes = (group: { title: string }): readonly string[] | undefined =>
  (group as { types?: readonly string[] }).types;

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
      case 'color': return typeof val === 'string' && /^#[\da-f]{6}$/i.test(val);
      case 'select': return typeof val === 'string' && field.options.includes(val);
      case 'number': return typeof val === 'number' && Number.isInteger(val) && val >= field.min && val <= field.max;
    }
  });
}
