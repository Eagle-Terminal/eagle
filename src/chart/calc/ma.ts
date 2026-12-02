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
