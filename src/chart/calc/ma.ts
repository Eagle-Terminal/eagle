/**
 * Médias e janelas sobre séries numéricas. Convenção da pasta `calc/`: uma série é um `number[]`
 * alinhado às barras, com `NaN` onde o valor não existe (começo da janela). Funções puras.
 */
export type Series = number[]

export type MaType = 'SMA' | 'EMA' | 'WMA' | 'RMA'

const nans = (n: number): Series => new Array<number>(n).fill(NaN)

/** Média simples; NaN enquanto a janela tiver algum valor ausente. */
export function sma(values: Series, n: number): Series {
  const out = nans(values.length)
  let sum = 0
  let valid = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isNaN(v)) {
      sum = 0
      valid = 0
      continue
    }
    sum += v
    valid++
    if (valid > n) {
      sum -= values[i - n]
      valid = n
    }
    if (valid === n) out[i] = sum / n
  }
  return out
}

/** Média exponencial genérica: semente = SMA dos primeiros `n` valores válidos, depois `alpha`. */
function smoothed(values: Series, n: number, alpha: number): Series {
  const out = nans(values.length)
  let prev = NaN
  let seed = 0
  let count = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isNaN(v)) continue
    if (Number.isNaN(prev)) {
      seed += v
      count++
      if (count === n) out[i] = prev = seed / n
      continue
    }
    out[i] = prev = alpha * v + (1 - alpha) * prev
  }
  return out
}

export const ema = (values: Series, n: number): Series => smoothed(values, n, 2 / (n + 1))

/** Média de Wilder (RSI, ATR): alfa 1/n. */
export const rma = (values: Series, n: number): Series => smoothed(values, n, 1 / n)

/** Média ponderada linear (peso 1…n, o mais recente pesa n). */
export function wma(values: Series, n: number): Series {
  const out = nans(values.length)
  const div = (n * (n + 1)) / 2
  for (let i = n - 1; i < values.length; i++) {
    let s = 0
    for (let k = 0; k < n; k++) s += values[i - k] * (n - k)
    out[i] = s / div
  }
  return out
}

export function movingAverage(type: MaType, values: Series, n: number): Series {
  switch (type) {
    case 'EMA':
      return ema(values, n)
    case 'WMA':
      return wma(values, n)
    case 'RMA':
      return rma(values, n)
    default:
      return sma(values, n)
  }
}

/** Desvio padrão populacional da janela (como nas Bollinger Bands). */
export function stdev(values: Series, n: number): Series {
  const mean = sma(values, n)
  const out = nans(values.length)
  for (let i = n - 1; i < values.length; i++) {
    if (Number.isNaN(mean[i])) continue
    let s = 0
    for (let k = 0; k < n; k++) s += (values[i - k] - mean[i]) ** 2
    out[i] = Math.sqrt(s / n)
  }
  return out
}

function extreme(values: Series, n: number, better: (a: number, b: number) => boolean, allowPartial = false): Series {
  const out = nans(values.length)
  const dq: number[] = [] // índices com valores monotônicos
  for (let i = 0; i < values.length; i++) {
    while (dq.length && !better(values[dq[dq.length - 1]], values[i])) dq.pop()
    dq.push(i)
    if (dq[0] <= i - n) dq.shift()
    if (allowPartial || i >= n - 1) out[i] = values[dq[0]]
  }
  return out
}

/** Mínima das últimas `n` barras (inclui a atual). */
export const lowest = (values: Series, n: number): Series => extreme(values, n, (a, b) => a < b)
export const highest = (values: Series, n: number, allowPartial = false): Series =>
  extreme(values, n, (a, b) => a > b, allowPartial)
