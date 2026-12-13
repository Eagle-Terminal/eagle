import type { Bar } from '../barAggregation.ts'
import { sma, type Series } from './ma.ts'
import { yearHighLow } from './indicators.ts'

/**
 * Trend Template (doc 04). A descrição da paleta diz que são 9 critérios, avaliados sempre nas
 * barras **diárias** (os outros timeframes só recebem a cor), com SMA 50/150/200 e "200 subindo há
 * pelo menos um mês" comparado a ~30 barras atrás. A tabela não foi lida; a cópia usa os critérios
 * clássicos de tendência de alta, com o primeiro dividido em dois para dar 9 (aproximação):
 * 1. fechamento > MA 150; 2. fechamento > MA 200; 3. MA 150 > MA 200; 4. MA 200 acima da de 30
 * barras atrás; 5. MA 50 > MA 150 e MA 200; 6. fechamento > MA 50; 7. pelo menos 30% acima da
 * mínima de 52 semanas; 8. no máximo 25% abaixo da máxima de 52 semanas; 9. RS rating ≥ 70 (do
 * snapshot; sem rating fica indefinido).
 */
export interface Criterion {
  id: string
  label: string
  pass: boolean | null
}

const RISING_BARS = 30

export function trendTemplate(bars: Bar[], o: { rsRating: number | null }) {
  const closes = bars.map((b) => b.close)
  const m50 = sma(closes, 50)
  const m150 = sma(closes, 150)
  const m200 = sma(closes, 200)
  const year = yearHighLow(bars)
  const checks = (i: number): boolean[] => {
    const c = closes[i]
    return [
      c > m150[i],
      c > m200[i],
      m150[i] > m200[i],
      m200[i] > m200[i - RISING_BARS],
      m50[i] > m150[i] && m50[i] > m200[i],
      c > m50[i],
      c >= year.low[i] * 1.3,
      c >= year.high[i] * 0.75,
    ]
  }
  const ready = (i: number) => i >= RISING_BARS && Number.isFinite(m200[i - RISING_BARS])
  const scores: Series = bars.map((_, i) => (ready(i) ? checks(i).filter(Boolean).length : NaN))
  const last = bars.length - 1
  const price = last >= 0 && ready(last) ? checks(last) : null
  const labels: [string, string][] = [
    ['aboveMa150', 'Price > 150 MA'],
    ['aboveMa200', 'Price > 200 MA'],
    ['ma150Above200', '150 MA > 200 MA'],
    ['ma200Rising', '200 MA rising 1M'],
    ['ma50Above', '50 MA > 150 & 200 MA'],
    ['aboveMa50', 'Price > 50 MA'],
    ['aboveLow', '≥ 30% above 52W low'],
    ['nearHigh', 'Within 25% of 52W high'],
  ]
  const criteria: Criterion[] = labels.map(([id, label], k) => ({ id, label, pass: price ? price[k] : null }))
  criteria.push({ id: 'rs', label: 'RS Rating ≥ 70', pass: o.rsRating === null ? null : o.rsRating >= 70 })
  return { criteria, score: criteria.filter((c) => c.pass === true).length, scores }
}
