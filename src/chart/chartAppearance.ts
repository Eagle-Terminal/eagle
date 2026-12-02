import type { StudyField } from './technicalCatalog.ts';

const color = (key: string, label: string, initial: string) => ({ key, label, initial, type: 'color' as const });
const flag = (key: string, label: string, initial: boolean) => ({ key, label, initial, type: 'checkbox' as const });
const select = (key: string, label: string, initial: string, options: readonly string[]) => ({ key, label, initial, options, type: 'select' as const });
const number = (key: string, label: string, initial: number, min: number, max: number): Exclude<StudyField, { type: 'datetime' }> =>
  ({ key, label, initial, min, max, step: 1, type: 'number' });
const lineStyles = ['solid', 'dashed', 'dotted'] as const;

export const CHART_APPEARANCE_GROUPS = [
  { title: 'Candle styling', tab: 'Chart', fields: [
    flag('previousClose', 'Color by previous close', false), flag('body', 'Body', true), flag('border', 'Borders', true), flag('wick', 'Wicks', true),
    color('borderUp', 'Up border', '#86edaa'), color('borderDown', 'Down border', '#ff989c'),
    color('wickUp', 'Up wick', '#86edaa'), color('wickDown', 'Down wick', '#ff989c'),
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
    flag('allowOverlap', 'Allow overlapping labels', false),
    flag('symbolName', 'Symbol name on scale', false), flag('customSymbolColor', 'Use custom price line color', false),
    color('symbolColor', 'Last price color', '#858585'),
    flag('symbolValue', 'Last price label', false), flag('symbolLine', 'Last price line', false),
    number('symbolWidth', 'Price line width', 1, 1, 4), select('symbolStyle', 'Price line style', 'dotted', lineStyles),
  ]},
  { title: 'Margins and navigation', tab: 'Chart', fields: [
    number('topMargin', 'Top margin (%)', 14, 0, 40), number('bottomMargin', 'Bottom margin (%)', 10, 0, 40),
    number('rightMargin', 'Right margin (bars)', 3, 0, 100), flag('keepOffset', 'Keep candle offset on symbol change', false),
  ]},
  { title: 'Display', tab: 'Display', fields: [
    select('theme', 'Theme', 'Eagle Dark', ['Eagle Dark', 'Light', 'Custom']),
    select('timezone', 'Time zone (intraday)', 'America/New_York', ['America/New_York', 'America/Los_Angeles', 'UTC', 'Europe/Lisbon', 'Europe/London', 'America/Sao_Paulo']),
    select('hourFormat', 'Hour format', '12h', ['12h', '24h']),
    select('displaySize', 'Display size', 'M', ['S', 'M', 'L', 'XL']),
    flag('dataBox', 'Hover data box', false),
    flag('watermark', 'Watermark', false), color('watermarkColor', 'Watermark color', '#858585'),
    select('watermarkAlign', 'Watermark alignment', 'center', ['left', 'center', 'right']),
    number('watermarkX', 'Watermark X (%)', 50, 0, 100), number('watermarkY', 'Watermark Y (%)', 38, 0, 100),
    number('watermarkSize', 'Watermark size', 26, 10, 72),
  ]},
  { title: 'Fields', tab: 'Data Bar', fields: [
    flag('dataSymbol', 'Symbol and data source', true), flag('dataTimeframe', 'Timeframe', true), flag('dataDate', 'Date', false),
    flag('dataOpen', 'Open', true), flag('dataHigh', 'High', true), flag('dataLow', 'Low', true), flag('dataClose', 'Close', true),
    flag('dataVolume', 'Volume', true), flag('dataDollarVolume', 'Dollar volume', false), flag('dataChange', 'Price change', false), flag('dataChangePct', 'Price change (%)', false),
  ]},
] as const;

export function resetAppearanceTab(value: AdvancedAppearance | undefined, tab: 'Chart' | 'Display' | 'Data Bar') {
  const keys = new Set(CHART_APPEARANCE_GROUPS.filter(group => group.tab === tab).flatMap(group => group.fields.map(field => field.key)));
  return Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => !keys.has(key)));
}

export const DATA_BOX_FIELDS = ['Open', 'High', 'Low', 'Close', 'Volume', 'Change', 'Change %'] as const;
export type DataBoxField = typeof DATA_BOX_FIELDS[number];
export type DataBoxSettings = { field: DataBoxField; show: boolean }[];

export const defaultDataBox = (): DataBoxSettings => DATA_BOX_FIELDS.map(field => ({ field, show: true }));

export function validDataBox(value?: DataBoxSettings) {
  return value === undefined || Array.isArray(value) && value.length === DATA_BOX_FIELDS.length &&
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
