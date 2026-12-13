import { MARKET_NEGATIVE, MARKET_POSITIVE } from '../appearance.ts';
import { CANDLE_PATTERNS, CANDLE_PATTERN_DEFAULTS } from './calc/candlePatterns.ts';
import { MA_SOURCES, RS_BENCHMARKS } from './studySettings.ts';
import { pivotMethods, pivotPeriods } from './calc/referenceStudies.ts';

export type StudyField =
  { key: string; label: string; type: 'number'; initial: number; min: number; max: number; step: number } |
  { key: string; label: string; type: 'color'; initial: string } |
  { key: string; label: string; type: 'select'; initial: string; options: readonly string[] } |
  { key: string; label: string; type: 'checkbox'; initial: boolean } |
  { key: string; label: string; type: 'datetime'; initial: string };

type StudyDefinition = { id: string; name: string; short: string; placement: 'price' | 'panel'; intradayOnly?: boolean; fields: StudyField[] };
export type StudyValues = Record<string, boolean | string | number>;

const number = (key: string, label: string, initial: number, min = 1, max = 500, step = 1): StudyField =>
  ({ key, label, initial, min, max, step, type: 'number' });
const color = (key: string, label: string, initial: string): StudyField => ({ key, label, initial, type: 'color' });
const flag = (key: string, label: string, initial = true): StudyField => ({ key, label, initial, type: 'checkbox' });
const select = (key: string, label: string, initial: string, options: readonly string[]): StudyField => ({ key, label, initial, options, type: 'select' });
export const averageSourceField = select('source', 'Price source', 'Close', MA_SOURCES);
const volumeFields = [
  flag('averageOn', 'Volume average'), number('average', 'MA Length', 20),
  color('averageColor', 'Average color', '#2563eb'), flag('previousClose', 'Color by previous close'),
  flag('customColors', 'Use custom up/down colors', false), color('up', 'Up volume', MARKET_POSITIVE), color('down', 'Down volume', MARKET_NEGATIVE),
];
const auxiliaryFields: Record<string, StudyField[]> = { sma: [averageSourceField], ema: [averageSourceField], volume: volumeFields };
const source = averageSourceField;
const index = select('benchmark', 'Benchmark', 'SPY', RS_BENCHMARKS);
const length = (value: number) => number('length', 'Period', value);
export const guppyGroups = [
  { key: 'short', label: 'Short', periods: [3, 5, 8, 10, 12, 15] },
  { key: 'long', label: 'Long', periods: [30, 35, 40, 45, 50, 60] },
];
const blue = '#7aa8f8', gold = '#e0b669', green = MARKET_POSITIVE, red = MARKET_NEGATIVE, gray = '#888888';
const profileFields = [
  number('rows', 'Price Rows', 24, 2, 80), number('area', 'Value Area %', 70, 1, 100),
  number('width', 'Profile width (%)', 32, 5, 100), select('placement', 'Placement', 'Right', ['Right', 'Left']),
  flag('histogram', 'Show histogram'), flag('showPoc', 'Show POC'), flag('showVa', 'Show VAH and VAL'),
  color('up', 'Up volume', green), color('down', 'Down volume', red),
  color('poc', 'Point of control', gold), color('value', 'Value area levels', blue),
];
const oscillatorStyle = [number('upper', 'Upper level', 80, 0, 100), number('lower', 'Lower level', 20, 0, 100), color('signalColor', 'Signal color', gold)];

// The definitions also validate saved charts and templates from builds that exposed these studies.
const studyDefinitions = [
  { id: 'vwma', name: 'Volume Weighted Moving Average', short: 'VWMA', placement: 'price', fields: [length(20), source] },
  { id: 'dema', name: 'Double Exponential Moving Average', short: 'DEMA', placement: 'price', fields: [length(20), source] },
  { id: 'tema', name: 'Triple Exponential Moving Average', short: 'TEMA', placement: 'price', fields: [length(20), source] },
  { id: 'hma', name: 'Hull Moving Average', short: 'HMA', placement: 'price', fields: [length(9), source] },
  { id: 'alma', name: 'Arnaud Legoux Moving Average', short: 'ALMA', placement: 'price', fields: [
    length(9), source, number('offset', 'Offset', 0.85, 0, 1, 0.01), number('sigma', 'Sigma', 6, 0.1, 30, 0.1), flag('floor', 'Floor Gaussian center', false),
  ] },
  { id: 'standardPivots', name: 'Pivot Points Standard', short: 'PIV', placement: 'price', fields: [
    select('method', 'Type', 'Traditional', pivotMethods), select('period', 'Pivot timeframe', 'Daily', pivotPeriods),
    number('history', 'Periods to show', 15, 1, 100), flag('showLabels', 'Show labels'),
    flag('showPivot', 'Pivot'), flag('showSupport', 'Support'), flag('showResistance', 'Resistance'),
    color('support', 'Support color', green), color('resistance', 'Resistance color', red),
  ] },
  { id: 'openingRange', name: 'Opening Range Breakout', short: 'ORB', placement: 'price', intradayOnly: true, fields: [
    number('duration', 'Opening range (minutes)', 15, 1, 390), number('history', 'Sessions to show', 5, 1, 15),
    flag('showMid', 'Show midpoint', false), flag('showBreakout', 'Mark first breaks'),
    color('upperColor', 'High color', green), color('lowerColor', 'Low color', red), color('midColor', 'Midpoint color', gold),
  ] },
  { id: 'stochRsi', name: 'Stochastic RSI', short: 'SRSI', placement: 'panel', fields: [
    number('rsiLength', 'RSI period', 14), length(14), number('smooth', 'K smoothing', 3), number('signal', 'D period', 3), source, ...oscillatorStyle,
  ] },
  { id: 'cci', name: 'Commodity Channel Index', short: 'CCI', placement: 'panel', fields: [
    length(20), select('source', 'Price source', 'HLC3', MA_SOURCES),
    number('upper', 'Upper level', 100, 0, 500), number('lower', 'Lower level', -100, -500, 0),
  ] },
  { id: 'tsi', name: 'True Strength Index', short: 'TSI', placement: 'panel', fields: [
    number('long', 'Long period', 25), number('short', 'Short period', 13), number('signal', 'Signal period', 13), source,
    flag('showSignal', 'Show signal'), color('signalColor', 'Signal color', gold),
  ] },
  { id: 'connorsRsi', name: 'Connors RSI', short: 'CRSI', placement: 'panel', fields: [
    number('rsiLength', 'Price RSI period', 3), number('streak', 'Streak RSI period', 2),
    number('rank', 'Percent rank period', 100, 2, 500), number('upper', 'Upper level', 90, 0, 100),
    number('lower', 'Lower level', 10, 0, 100),
  ] },
  { id: 'williamsR', name: 'Williams %R', short: '%R', placement: 'panel', fields: [
    length(14), number('upper', 'Upper level', -20, -100, 0), number('lower', 'Lower level', -80, -100, 0),
  ] },
  { id: 'bbWidth', name: 'Bollinger BandWidth', short: 'BBW', placement: 'panel', fields: [
    length(20), number('mult', 'Standard deviations', 2, 0.1, 10, 0.1), source,
  ] },
  { id: 'bbPercent', name: 'Bollinger Bands %B', short: '%B', placement: 'panel', fields: [
    length(20), number('mult', 'Standard deviations', 2, 0.1, 10, 0.1), source, flag('showMid', 'Show 0.5 reference'),
  ] },
  { id: 'donchian', name: 'Donchian Channel', short: 'DC', placement: 'price', fields: [
    length(20), color('mid', 'Basis color', gold), flag('fill', 'Fill channel'),
  ] },
  { id: 'obv', name: 'On Balance Volume', short: 'OBV', placement: 'panel', fields: [] },
  { id: 'cmf', name: 'Chaikin Money Flow', short: 'CMF', placement: 'panel', fields: [length(20)] },
  { id: 'chaikin', name: 'Chaikin Oscillator', short: 'CHO', placement: 'panel', fields: [
    number('fast', 'Fast EMA', 3), number('slow', 'Slow EMA', 10),
  ] },
  { id: 'visibleProfile', name: 'Volume Profile Visible Range', short: 'VPVR', placement: 'price', fields: profileFields },
  { id: 'fixedProfile', name: 'Volume Profile Fixed Range', short: 'VPFR', placement: 'price', fields: [
    { key: 'start', label: 'Range start (exchange time)', type: 'datetime', initial: '' },
    { key: 'end', label: 'Range end (exchange time)', type: 'datetime', initial: '' },
    ...profileFields,
  ] },
  { id: 'levels', name: 'Levels', short: 'LVL', placement: 'price', fields: [
    select('period', 'Reference timeframe', 'Daily', ['Session', 'Daily', 'Weekly']),
    number('length', 'ATR period', 14), number('mult', 'ATR multiplier', 1, 0.1, 10, 0.1),
    number('history', 'Periods to show', 5, 1, 100), flag('showLabels', 'Show labels'), flag('showOpen', 'Show open'),
    color('upperColor', 'Upper color', green), color('lowerColor', 'Lower color', red),
  ] },
  { id: 'baseCount', name: 'Base Count', short: 'BC', placement: 'price', fields: [
    number('length', 'Consolidation bars', 20, 2, 250), number('minDepth', 'Minimum depth (%)', 5, 0, 50, 0.1),
    number('maxDepth', 'Maximum depth (%)', 30, 1, 80, 0.1), number('reset', 'Reset drawdown (%)', 20, 1, 80, 0.1),
    flag('showPivot', 'Show breakout pivot'),
  ] },
  { id: 'vwap', name: 'Volume Weighted Average Price', short: 'VWAP', placement: 'price', fields: [] },
  { id: 'sessionProfile', name: 'Session Volume Profile', short: 'SVP', placement: 'price', intradayOnly: true, fields: [
    select('session', 'Session Type', 'All', ['All', 'Each', 'Pre-market', 'Market', 'Post-market']),
    number('rows', 'Price Rows', 24, 2, 80), number('area', 'Value Area %', 70, 1, 100),
    color('up', 'Up volume', green), color('down', 'Down volume', red),
    color('poc', 'Point of control', gold), color('value', 'Value area levels', blue),
  ]},
  { id: 'wma', name: 'Weighted Moving Average', short: 'WMA', placement: 'price', fields: [length(20), source] },
  { id: 'yearhl', name: '52 Week High/Low', short: '52W', placement: 'price', fields: [color('high', 'High color', green), color('low', 'Low color', red)] },
  { id: 'rsi', name: 'Relative Strength Index', short: 'RSI', placement: 'panel', fields: [length(14), source, number('upper', 'Upper level', 70, 0, 100), number('lower', 'Lower level', 30, 0, 100)] },
  { id: 'macd', name: 'MACD', short: 'MACD', placement: 'panel', fields: [number('fast', 'Fast EMA', 12), number('slow', 'Slow EMA', 26), number('signal', 'Signal EMA', 9), source,
    color('signalColor', 'Signal color', gold), color('up', 'Positive histogram', green), color('down', 'Negative histogram', red)] },
  { id: 'bb', name: 'Bollinger Bands', short: 'BB', placement: 'price', fields: [length(20), number('mult', 'Standard deviations', 2, 0.1, 10, 0.1), source,
    color('mid', 'Basis color', gold), flag('fill', 'Fill bands')] },
  { id: 'atr', name: 'Average True Range', short: 'ATR', placement: 'panel', fields: [length(14)] },
  { id: 'adr', name: 'Average Daily Range %', short: 'ADR', placement: 'panel', fields: [length(20)] },
  { id: 'stochastic', name: 'Stochastic Oscillator', short: 'STO', placement: 'panel', fields: [length(14), number('smooth', 'K smoothing', 3), number('signal', 'D period', 3),
    color('signalColor', 'D color', gold), color('upperColor', 'Overbought line', red), color('lowerColor', 'Oversold line', green), number('upper', 'Upper level', 80, 0, 100), number('lower', 'Lower level', 20, 0, 100)] },
  { id: 'guppy', name: 'Guppy Multiple Moving Average', short: 'GMMA', placement: 'price', fields: [source, color('short', 'Short-term group', blue), color('long', 'Long-term group', gold), flag('badges', 'Price axis badges', false),
    ...guppyGroups.flatMap(group => group.periods.flatMap((period, i) => [
      number(group.key + 'Length' + i, `${group.label} EMA ${i + 1} period`, period),
      color(group.key + 'Color' + i, `${group.label} EMA ${i + 1} color`, group.key === 'short' ? blue : gold),
    ])),
  ] },
  { id: 'roc', name: 'Rate of Change', short: 'ROC', placement: 'panel', fields: [length(9)] },
  { id: 'keltner', name: 'Keltner Channels', short: 'KC', placement: 'price', fields: [length(20), number('atr', 'ATR period (0 = match EMA)', 0, 0), number('mult', 'ATR multiplier', 1.5, 0.1, 30, 0.1), source, color('middleColor', 'Middle line', blue), flag('fill', 'Fill bands')] },
  { id: 'supertrend', name: 'SuperTrend', short: 'ST', placement: 'price', fields: [length(10), number('mult', 'ATR multiplier', 3, 0.1, 30, 0.1), color('up', 'Up color', green), color('down', 'Down color', red)] },
  { id: 'sar', name: 'Parabolic SAR', short: 'SAR', placement: 'price', fields: [number('start', 'Start', 0.02, 0.01, 1, 0.01), number('increment', 'Increment', 0.02, 0.01, 1, 0.01), number('max', 'Maximum', 0.2, 0.01, 1, 0.01)] },
  { id: 'dmi', name: 'Directional Movement Index', short: 'DMI', placement: 'panel', fields: [length(14), number('smooth', 'ADX smoothing', 14), color('plus', '+DI color', green), color('minus', '−DI color', red)] },
  { id: 'ichimoku', name: 'Ichimoku Cloud', short: 'ICH', placement: 'price', fields: [number('conversion', 'Conversion period', 9), number('base', 'Base period', 26),
    number('span', 'Leading span B period', 52), number('displacement', 'Displacement', 26), number('lagging', 'Lagging period', 26), color('baseColor', 'Base color', gold), color('lagColor', 'Lagging span color', '#047857'),
    color('up', 'Bullish cloud', green), color('down', 'Bearish cloud', red), flag('fill', 'Fill cloud')] },
  { id: 'avwap', name: 'Anchored VWAP', short: 'AVW', placement: 'price', fields: [
    { key: 'anchor', label: 'Anchor date and time (UTC)', type: 'datetime', initial: '' }, number('lookback', 'Default bars back (0 = all)', 0, 0), select('source', 'Price source', 'OHLC4', MA_SOURCES),
  ] },
  { id: 'offHigh', name: 'Off 52-Week High', short: 'OFF', placement: 'panel', fields: [flag('cutoff', 'Cut off at 25% below high')] },
  { id: 'udVolume', name: 'Up/Down Volume Ratio', short: 'U/D', placement: 'panel', fields: [length(50), number('highlight', 'Background highlight', 1, 0, 100, 0.1), color('background', 'Highlight color', green)] },
  { id: 'evol', name: 'Enhanced Volume', short: 'EVOL', placement: 'panel', fields: [number('average', 'Volume average period', 50), flag('previousClose', 'Color by previous close'),
    flag('pivots', 'Pocket pivots'), number('pivotLength', 'Pocket pivot period', 10), flag('dryup', 'Dry-ups'), number('dryRatio', 'Dry-up ratio', 0.5, 0.05, 2, 0.05),
    flag('record', 'Record volume'), flag('recordHve', 'Highest volume in the long window'), flag('recordHv1', 'Highest volume in a year'),
    flag('averageOn', 'Volume average'),
    flag('distribution', 'Distribution bars', false), flag('accumulation', 'Accumulation bars', false),
    flag('labelDistribution', 'Label distribution', false), flag('labelAccumulation', 'Label accumulation', false),
    flag('labelRecords', 'Label record volume', true), flag('labelPeaks', 'Label volume peaks', false),
    flag('smartLog', 'Logarithmic volume scale', false), flag('stats', 'Show volume statistics', false),
    flag('statAvgVol', 'Average volume in statistics'), flag('statAvgDollar', 'Average dollar volume in statistics'), flag('statUd', 'Up/down volume in statistics'),
    color('labelColor', 'Volume label color', gold), number('udLength', 'Up/down period', 50), number('dollarLength', 'Dollar volume period', 20),
    color('distributionColor', 'Distribution color', '#7f1d1d'), color('accumulationColor', 'Accumulation color', '#14532d'),
    color('averageColor', 'Average color', '#e040fb'), color('up', 'Up color', green), color('down', 'Down color', red),
    color('pivot', 'Pocket pivot color', blue), color('dry', 'Dry-up color', gray), color('recordColor', 'Record volume color', gold)] },
  { id: 'atrMultiple', name: 'ATR% Multiple from MA', short: 'ATR×', placement: 'price', fields: [number('atr', 'ATR period', 14), number('ma', 'MA period', 50),
    number('threshold', 'Highlight threshold', 10, 0, 100, 0.5), flag('readout', 'Show table'),
    flag('rowMultiple', 'Show ATR% multiple'), flag('rowGain', 'Show gain from MA'), flag('rowAtr', 'Show ATR'), flag('rowAtrPct', 'Show ATR %'),
    select('position', 'Table position', 'bottom-right', ['top-left', 'top-right', 'bottom-left', 'bottom-right']),
    number('textSize', 'Table text size', 11, 9, 14), color('textColor', 'Table text color', '#ffa500'), color('highlight', 'Threshold color', '#ff0000'),
    flag('signals', 'Show signals'), select('shape', 'Marker shape', 'cross', ['cross', 'circle', 'diamond', 'square', 'triangleUp', 'triangleDown']),
    select('location', 'Marker position', 'above', ['above', 'below']), number('size', 'Marker size', 6, 2, 16), color('markerColor', 'Marker color', '#ff8c00')] },
  { id: 'priceLabels', name: 'Price Labels', short: 'PL', placement: 'price', fields: [number('length', 'Period', 9, 1, 100), flag('high', 'Show highs'), flag('low', 'Show lows'),
    flag('change', 'Show percent change'), flag('dots', 'Dots only', false), flag('support', 'Support and resistance', false), number('maxLines', 'Maximum open lines', 20, 1, 100), number('textSize', 'Label text size', 14, 8, 24),
    color('highColor', 'High color', green), color('lowColor', 'Low color', red)] },
  { id: 'rmv', name: 'Relative Measured Volatility (approx.)', short: 'RMV', placement: 'panel', fields: [length(15), number('tight', 'Tight level', 15, 0, 100), number('volatile', 'Volatile level', 60, 0, 100)] },
  { id: 'marketTrend', name: 'Market Trend (approx.)', short: 'MT', placement: 'price', fields: [index, length(21), select('type', 'Average', 'EMA', ['SMA', 'EMA']),
    color('aboveRising', 'Above rising average', green), color('belowRising', 'Below rising average', gold),
    color('aboveDeclining', 'Above declining average', blue), color('belowDeclining', 'Below declining average', red)] },
  { id: 'marketCycle', name: 'Market Cycle (approx.)', short: 'MC', placement: 'panel', fields: [index, length(21), select('type', 'Average', 'EMA', ['SMA', 'EMA']),
    color('up', 'Positive color', green), color('down', 'Negative color', red), flag('background', 'Show background', false)] },
  { id: 'trendTemplate', name: 'Trend Template (approx.)', short: 'TT', placement: 'price', fields: [flag('table', 'Show table'),
    select('position', 'Table position', 'top-right', ['top-left', 'top-right', 'bottom-left', 'bottom-right'])] },
  { id: 'candlePatterns', name: 'Candle Patterns', short: 'PAT', placement: 'price', fields: [
    flag('requireTrend', 'Require prior trend', CANDLE_PATTERN_DEFAULTS.requireTrend),
    flag('extraShapes', 'Spinning tops and marubozu', CANDLE_PATTERN_DEFAULTS.extraShapes),
    number('dojiSize', 'Doji size', CANDLE_PATTERN_DEFAULTS.dojiSize, 0, 1, 0.01),
    number('trendLookback', 'Trend lookback', CANDLE_PATTERN_DEFAULTS.trendLookback),
    number('minTrendMove', 'Minimum move (%)', CANDLE_PATTERN_DEFAULTS.minTrendMove, 0, 100, 0.1),
    number('maxPatterns', 'Maximum labels (0 = all)', 0, 0, 1000), color('up', 'Bullish color', green),
    color('down', 'Bearish color', red), color('neutral', 'Neutral color', gray),
    ...Object.entries(CANDLE_PATTERNS).map(([key, [name]]) => flag(key, name)),
  ]},
  { id: 'breakouts', name: '4% Breakouts', short: '4%', placement: 'price', fields: [flag('colorBars', 'Color price bars'), color('up', 'Breakout color', green), color('down', 'Breakdown color', red)] },
  { id: 'navigator', name: 'Market Navigator (approx.)', short: 'NAV', placement: 'price', fields: [
    select('mode', 'Signal mode', 'Combined', ['Combined', 'Individual Signals']), number('buyCount', 'Buy signal threshold', 3, 1, 10),
    number('sellCount', 'Sell signal threshold', 3, 1, 10), flag('buy', 'Show buy markers'), flag('sell', 'Show sell markers'),
    color('buyColor', 'Buy color', green), color('sellColor', 'Sell color', red),
    ...(['buy', 'sell'] as const).flatMap(side => Array.from({ length: 10 }, (_, i) => flag(side + (i + 1), `${side === 'buy' ? 'Buy' : 'Sell'} condition ${i + 1}`))),
  ]},
  { id: 'basePivots', name: 'Base Pivots (approx.)', short: 'BASE', placement: 'price', fields: [
    number('lookback', 'Lookback', 15), number('maxPivots', 'Maximum pivots (0 = all)', 0, 0, 100),
    number('merge', 'Merge (%)', 3, 0, 50, 0.1), select('mode', 'Breakout mode', 'Percent', ['Percent', 'ADR']),
    number('breakout', 'Breakout (%)', 2, 0.1, 50, 0.1), number('adr', 'ADR period', 20), number('mult', 'ADR multiplier', 1, 0.1, 20, 0.1),
    flag('price', 'Show price level'), flag('stats', 'Show pivot statistics'), select('style', 'Line style', 'dotted', ['solid', 'dashed', 'dotted']),
  ]},
  { id: 'rmvPivots', name: 'RMV Pivots (approx.)', short: 'RMVP', placement: 'price', fields: [
    number('lookback', 'RMV lookback', 15, 1, 150), number('tight', 'Tight level', 10, 0, 100, 0.1), number('maxPivots', 'Maximum pivots (0 = all)', 2, 0, 100),
    number('merge', 'Merge (%)', 0.3, 0, 50, 0.1), select('mode', 'Breakout mode', 'ADR', ['Percent', 'ADR']),
    number('breakout', 'Breakout (%)', 2, 0.1, 50, 0.1), number('adr', 'ADR period', 20), number('mult', 'ADR multiplier', 1.5, 0.1, 20, 0.1),
    flag('price', 'Show price level', false), select('style', 'Line style', 'solid', ['solid', 'dashed', 'dotted']),
  ]},
] as const satisfies readonly StudyDefinition[];

export type TechnicalStudyId = typeof studyDefinitions[number]['id'];
const underReview = new Set<TechnicalStudyId>(['rmv', 'rmvPivots', 'basePivots', 'marketTrend', 'marketCycle', 'navigator', 'trendTemplate']);
export const TECHNICAL_STUDIES = studyDefinitions.filter(item => !underReview.has(item.id));
export const technicalDefinition = (id: string): StudyDefinition | undefined => studyDefinitions.find(item => item.id === id);
export const seriesOverlayHasLayer = (kind: string) =>
  ['wma', 'vwma', 'dema', 'tema', 'hma', 'alma', 'bb', 'keltner', 'donchian', 'guppy', 'vwap', 'avwap', 'supertrend', 'sar', 'ichimoku', 'yearhl'].includes(kind);

export function indicatorFields(kind: string) {
  return technicalDefinition(kind)?.fields ?? auxiliaryFields[kind] ?? [];
}

const styleFields: Readonly<Record<string, readonly string[]>> = {
  standardPivots: ['showLabels', 'showPivot', 'showSupport', 'showResistance'],
  openingRange: ['showMid', 'showBreakout'], levels: ['showLabels', 'showOpen'], baseCount: ['showPivot'],
  stochRsi: ['upper', 'lower'], cci: ['upper', 'lower'], connorsRsi: ['upper', 'lower'], williamsR: ['upper', 'lower'],
  tsi: ['showSignal'], bbPercent: ['showMid'], donchian: ['fill'],
  fixedProfile: ['width', 'placement', 'histogram', 'showPoc', 'showVa'],
  visibleProfile: ['width', 'placement', 'histogram', 'showPoc', 'showVa'],
  volume: ['customColors'],
  bb: ['fill'],
  rsi: ['upper', 'lower'],
  stochastic: ['upper', 'lower'],
  guppy: ['badges'],
  keltner: ['fill'],
  ichimoku: ['fill'],
  atrMultiple: ['position', 'textSize', 'signals', 'shape', 'location', 'size'],
  priceLabels: ['textSize'],
};

export function studyFieldTab(kind: string, field: StudyField) {
  return field.type === 'color' || styleFields[kind]?.includes(field.key) ? 'Style' : 'Inputs';
}

export function validTechnicalValues(kind: string, values: StudyValues | undefined) {
  const fields = indicatorFields(kind);
  if (values === undefined) return true;
  if (Array.isArray(values) || typeof values !== 'object') return false;
  return !!values && Object.entries(values).every(([key, value]) => {
    const field = fields.find(item => item.key === key);
    if (!field) return false;
    switch (field.type) {
      case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max &&
        (field.step !== 1 || Number.isInteger(value));
      case 'color': return typeof value === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value);
      case 'select': return typeof value === 'string' && field.options.includes(value);
      case 'checkbox': return typeof value === 'boolean';
      case 'datetime': return typeof value === 'string' && (value === '' || /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value) && Number.isFinite(Date.parse(value)));
    }
  });
}
