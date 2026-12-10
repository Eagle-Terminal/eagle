/**
 * O fluxo grande de demonstração sai do mesmo fluxo total da outra caixa, para a conta
 * fechar: a baleia é uma fatia do que girou naquela hora, maior quando o giro aperta —
 * que é quando o dinheiro grande aparece mesmo — e menor na calmaria.
 */
import { previewDexFlow } from './dexFlowPreview.ts';
import { whaleTierOf } from './whaleFlow.ts';
import type { WhaleBucket } from './whaleFlow.ts';

const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);

export function previewWhaleFlow(token: string, tier: string, now: Date = new Date()): WhaleBucket[] {
  const level = whaleTierOf(tier);
  const seed = hash(token + tier);
  const all = previewDexFlow(token, now);
  const usual = all.reduce((total, item) => total + item.buy + item.sell, 0) / (all.length || 1);
  return all.map((item, step) => {
    const volume = item.buy + item.sell;
    /* Hora cheia é hora de baleia: a fatia grande cresce junto com o giro. */
    const heat = usual ? Math.min(2.2, volume / usual) : 1;
    const share = Math.min(0.8, level.share * (0.72 + 0.38 * heat) * (1 + 0.14 * Math.sin((step + seed) / 23)));
    /* A baleia não segue o varejo: ela pende para o lado dela, em ondas próprias. */
    const tilt = Math.min(0.88, Math.max(0.12, item.buy / (volume || 1)
      + 0.17 * Math.sin((step + seed * 2) / 41) + 0.07 * Math.sin((step + seed) / 9)));
    const big = volume * share;
    const trades = Math.round(big / level.size);
    return {
      at: item.at,
      buy: Math.round(big * tilt),
      sell: Math.round(big * (1 - tilt)),
      trades,
      price: item.price,
    };
  });
}
