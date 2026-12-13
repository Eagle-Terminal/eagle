import type { Bar } from '../barAggregation.ts'

export const CANDLE_PATTERNS = {
  doji: ['Doji', 'neutral'],
  eveningStar: ['Evening Star', 'down'],
  morningStar: ['Morning Star', 'up'],
  shootingStar: ['Shooting Star', 'down'],
  hammer: ['Hammer', 'up'],
  invertedHammer: ['Inverted Hammer', 'up'],
  bearishHarami: ['Bearish Harami', 'down'],
  bullishHarami: ['Bullish Harami', 'up'],
  bearishEngulfing: ['Bearish Engulfing', 'down'],
  bullishEngulfing: ['Bullish Engulfing', 'up'],
  piercingLine: ['Piercing Line', 'up'],
  bullishBelt: ['Bullish Belt', 'up'],
  bullishKicker: ['Bullish Kicker', 'up'],
  bearishKicker: ['Bearish Kicker', 'down'],
  hangingMan: ['Hanging Man', 'down'],
  darkCloudCover: ['Dark Cloud Cover', 'down'],
  spinningTop: ['Spinning Top', 'neutral'],
  bullishMarubozu: ['Bullish Marubozu', 'up'],
  bearishMarubozu: ['Bearish Marubozu', 'down'],
} as const

export type CandlePattern = keyof typeof CANDLE_PATTERNS
export const CANDLE_PATTERN_DEFAULTS = {
  requireTrend: true, extraShapes: false, dojiSize: 0.05, trendLookback: 5, minTrendMove: 2,
}

const twoBarPatterns = new Set<CandlePattern>([
  'bearishHarami', 'bullishHarami', 'bearishEngulfing', 'bullishEngulfing', 'piercingLine',
  'bullishKicker', 'bearishKicker', 'darkCloudCover',
])

function candle({ open, close, high, low }: Bar) {
  const top = Math.max(open, close)
  const bottom = Math.min(open, close)
  const range = high - low
  const size = top - bottom
  return { open, close, high, low, top, bottom, range, size, up: close > open, down: close < open,
    upper: high - top, lower: bottom - low, middle: (top + bottom) / 2, long: range > 0 && size >= 0.6 * range }
}

/** Named candle shapes from the public catalog, with Lab thresholds for bodies, wicks and prior trend. */
export function candlePatterns(
  bars: Bar[], overrides: Partial<typeof CANDLE_PATTERN_DEFAULTS> = {},
): CandlePattern[][] {
  const opts = { ...CANDLE_PATTERN_DEFAULTS, ...overrides }
  const candles = bars.map(candle)
  const trendBefore = (first: number) => {
    const reference = candles[first - 1 - opts.trendLookback]?.close
    return reference > 0 ? (candles[first - 1].close / reference - 1) * 100 : NaN
  }
  return candles.map((c, i) => {
    if (!(c.range > 0)) return []
    const patterns: CandlePattern[] = []
    const prev = candles[i - 1]
    const earlier = candles[i - 2]
    const trend = trendBefore(i)
    const doji = c.size <= opts.dojiSize * c.range
    const hasHammerWick = c.lower >= 2 * c.size && c.upper <= 0.15 * c.range
    if (doji) patterns.push('doji')
    else {
      if (hasHammerWick) {
        patterns.push(trend > 0 ? 'hangingMan' : 'hammer')
      }
      if (c.upper >= 2 * c.size && c.lower <= 0.15 * c.range) {
        patterns.push(trend < 0 ? 'invertedHammer' : 'shootingStar')
      }
    }
    if (opts.extraShapes) {
      if (c.size >= 0.9 * c.range) patterns.push(c.up ? 'bullishMarubozu' : 'bearishMarubozu')
      else if (!doji && c.size <= 0.3 * c.range && c.upper > c.size && c.lower > c.size)
        patterns.push('spinningTop')
    }
    if (c.up && c.long && c.lower <= 0.05 * c.range) patterns.push('bullishBelt')
    const engulfs = prev && c.top >= prev.top && c.bottom <= prev.bottom && c.size > prev.size
    // A smaller real body can be contained even if a wick crosses the prior candle.
    const harami = !doji && prev?.long && c.top <= prev.top && c.bottom >= prev.bottom && c.size <= 0.8 * prev.size
    if (c.up && prev?.down) {
      if (engulfs) patterns.push('bullishEngulfing')
      if (harami && !(hasHammerWick && c.low < prev.low)) patterns.push('bullishHarami')
      if (prev.long && c.open < prev.low && c.close > prev.middle && c.close < prev.open) patterns.push('piercingLine')
      if (c.long && prev.long && c.open >= prev.open) patterns.push('bullishKicker')
    }
    if (c.down && prev?.up) {
      if (engulfs) patterns.push('bearishEngulfing')
      if (harami) patterns.push('bearishHarami')
      if (prev.long && c.open > prev.high && c.close < prev.middle && c.close > prev.open) patterns.push('darkCloudCover')
      if (c.long && prev.long && c.open <= prev.open) patterns.push('bearishKicker')
    }
    if (earlier?.long && prev && prev.size < earlier.size / 2 && c.long) {
      if (earlier.down && prev.top < earlier.bottom && c.up && c.close > earlier.middle) patterns.push('morningStar')
      if (earlier.up && prev.bottom > earlier.top && c.down && c.close < earlier.middle) patterns.push('eveningStar')
    }
    if (!opts.requireTrend) return patterns
    return patterns.filter(key => {
      const tone = CANDLE_PATTERNS[key][1]
      if (tone === 'neutral' || key.endsWith('Marubozu')) return true
      const offset = key === 'morningStar' || key === 'eveningStar' ? 2 : twoBarPatterns.has(key) ? 1 : 0
      const prior = trendBefore(i - offset)
      return tone === 'up' ? prior <= -opts.minTrendMove : prior >= opts.minTrendMove
    })
  })
}
