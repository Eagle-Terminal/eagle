/**
 * As transferências grandes de demonstração saem do fluxo de baleia: quem troca na rede
 * também move entre carteiras e corretoras, e mais ou menos na mesma hora. O que vai
 * para corretora anda junto com a venda da baleia, que é a história que a caixa conta —
 * moeda chegando na corretora antes de aparecer à venda.
 */
import { whaleTierOf } from './whaleFlow.ts';
import { previewWhaleFlow } from './whaleFlowPreview.ts';
import type { TransferBucket } from './largeTransfers.ts';

const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 41);

export function previewLargeTransfers(token: string, tier: string, now: Date = new Date()): TransferBucket[] {
  const level = whaleTierOf(tier);
  const seed = hash(token + tier);
  return previewWhaleFlow(token, tier, now).map((item, step) => {
    const traded = item.buy + item.sell;
    /* Transferência é mais que troca: o mesmo dinheiro anda antes e depois de negociar. */
    const moved = traded * (1.35 + 0.3 * Math.sin((step + seed) / 29));
    const pressure = traded ? item.sell / traded : 0.5;
    /* Quem vendeu mandou moeda para a corretora; quem comprou tirou de lá. */
    const toExchange = moved * (0.18 + 0.3 * pressure) * (1 + 0.18 * Math.sin((step + seed * 2) / 19));
    const fromExchange = moved * (0.18 + 0.3 * (1 - pressure)) * (1 + 0.18 * Math.sin((step + seed) / 23));
    const between = Math.max(0, moved - toExchange - fromExchange);
    return {
      at: item.at,
      toExchange: Math.round(toExchange),
      fromExchange: Math.round(fromExchange),
      between: Math.round(between),
      count: Math.round(moved / (level.size * 1.4)),
    };
  });
}
