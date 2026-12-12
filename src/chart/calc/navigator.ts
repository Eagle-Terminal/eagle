import type { Bar } from '../barAggregation.ts'
import { ema, highest, lowest, sma } from './ma.ts'

export interface NavigatorSignals {
  buy: boolean[]
  sell: boolean[]
}

/** Vinte condições públicas. Convenções de repetição e igualdade são as da hipótese do Lab. */
export function navigatorSignals(bars: Bar[]): NavigatorSignals[] {
  const prices = bars.map(({ close }) => close)
  const ema21 = ema(prices, 21)
  const sma50 = sma(prices, 50)
  const sma200 = sma(prices, 200)
  const high14 = highest(bars.map(({ high }) => high), 14)
  const low14 = lowest(bars.map(({ low }) => low), 14)
  const distribution = bars.map((bar, i) => i > 0 && bar.high > bar.low
    && (bar.close - bar.low) / (bar.high - bar.low) < 0.5 && bar.volume > bars[i - 1].volume)
  let above = 0
  let below = 0
  return bars.map((bar, i) => {
    const previous = bars[i - 1]
    above = bar.close > ema21[i] ? above + 1 : 0
    below = bar.close < ema21[i] ? below + 1 : 0
    return {
      buy: [
        i > 0 && bar.close > ema21[i] && previous.close < ema21[i - 1],
        above >= 5,
        above >= 15,
        i > 0 && bar.close > sma50[i] && previous.close < sma50[i - 1],
        i > 0 && bar.close > sma200[i] && previous.close < sma200[i - 1],
        bar.low > sma50[i],
        i > 0 && bar.high > bar.low && (bar.close - bar.low) / (bar.high - bar.low) > 0.5 && bar.volume > previous.volume,
        i >= 14 && bar.high > high14[i - 1],
        i > 0 && bar.open < previous.low && bar.close > previous.high,
        i >= 25 && distribution[i - 25],
      ],
      sell: [
        i > 0 && bar.close < ema21[i] && previous.close > ema21[i - 1],
        below >= 5,
        below >= 15,
        i > 0 && bar.close < sma50[i] && previous.close > sma50[i - 1],
        i > 0 && bar.close < sma200[i] && previous.close > sma200[i - 1],
        i > 0 && bar.high < sma50[i] && previous.close > sma50[i - 1],
        distribution[i],
        i >= 14 && bar.low < low14[i - 1],
        i > 0 && bar.open > previous.high && bar.close < previous.low,
        i >= 6 && distribution.slice(i - 6, i + 1).filter(Boolean).length >= 3,
      ],
    }
  })
}
