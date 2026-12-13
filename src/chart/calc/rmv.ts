import type { Bar } from '../barAggregation.ts'

/**
 * RMV do gráfico, aproximação do Lab (nível 3; hipótese em evidence/indicadores/rmv/plano-diario.md).
 * Não é o campo "RMV - Nd" do Screener, que segue outra regra no backend.
 *
 * Para k barras até a atual, a(k) = ((máx H − mín H)/mín C + 1,5 × (máx C − mín C)/mín C + (máx L − mín L)/mín L) / 3.
 * A base é (3 × a(2) + a(3)) / 4, e o RMV normaliza a base atual entre o mínimo e o máximo das
 * últimas `lookback` bases, incluindo a atual. Usa só as barras recebidas: no Replay, o corte é o fim.
 * Devolve NaN onde não há leitura (aquecimento: as primeiras lookback + 1 barras).
 */
export function rmv(bars: Bar[], lookback: number): number[] {
  const n = Math.max(1, Math.floor(lookback))
  const spread = (i: number, k: number): number => {
    let hiH = -Infinity, loH = Infinity, hiL = -Infinity, loL = Infinity, hiC = -Infinity, loC = Infinity
    for (let j = i - k + 1; j <= i; j++) {
      const { high, low, close } = bars[j]
      hiH = Math.max(hiH, high); loH = Math.min(loH, high)
      hiL = Math.max(hiL, low); loL = Math.min(loL, low)
      hiC = Math.max(hiC, close); loC = Math.min(loC, close)
    }
    return ((hiH - loH) / loC + 1.5 * (hiC - loC) / loC + (hiL - loL) / loL) / 3
  }
  const base = bars.map((_, i) => (i < 2 ? NaN : (3 * spread(i, 2) + spread(i, 3)) / 4))
  return base.map((b, i) => {
    if (i < n + 1) return NaN
    let lo = Infinity, hi = -Infinity
    for (let j = i - n + 1; j <= i; j++) {
      // base infinita ou indefinida (mínimo não positivo) deixa a janela sem leitura
      if (!Number.isFinite(base[j])) return NaN
      lo = Math.min(lo, base[j]); hi = Math.max(hi, base[j])
    }
    // janela constante: convenção do Lab (nível 4), a base atual está no mínimo
    return hi - lo <= 1e-12 * hi ? 0 : ((b - lo) / (hi - lo)) * 100
  })
}
