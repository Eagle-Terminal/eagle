/**
 * Livro de demonstração: a poça é grossa colada no preço e vai afinando conforme se
 * afasta, com parede nos números redondos, que é onde o pessoal costuma deixar ordem. O
 * preço do meio é o mesmo da caixa de volume, para as caixas não se contradizerem.
 */
import { DEX_TOKENS } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';
import type { DepthBook, DepthStep } from './liquidityDepth.ts';

const STEP = 5;
const EDGE = 1000;
const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 23);

export function previewDepthBook(token: string, now: Date = new Date()): DepthBook {
  const found = DEX_TOKENS.find(item => item.symbol === token);
  const daily = found?.daily ?? 40_000_000;
  const flow = previewDexFlow(token, now);
  const last = flow[flow.length - 1];
  const seed = hash(token);
  const tau = 150 + seed % 120;
  /* Um lado quase nunca é igual ao outro: alguém está mais ansioso. */
  const lean = 0.5 + 0.1 * Math.sin(seed / 7);
  const raw: DepthStep[] = [];
  for (let bps = STEP; bps <= EDGE; bps += STEP) {
    const base = Math.exp(-bps / tau);
    const wall = bps % 100 === 0 ? 1.9 : bps % 50 === 0 ? 1.3 : 1;
    const bidNoise = 1 + 0.26 * Math.sin((bps + seed) / 37) + 0.12 * Math.sin(bps / 11);
    const askNoise = 1 + 0.26 * Math.sin((bps + seed * 3) / 41) + 0.12 * Math.sin((bps + 17) / 13);
    raw.push({ bps, bid: base * wall * bidNoise * lean, ask: base * wall * askNoise * (1 - lean) });
  }
  /* A régua: o que cabe dentro de 2% vale uns 6% do giro de um dia do token. */
  const inside = raw.filter(step => step.bps <= 200)
    .reduce((total, step) => total + step.bid + step.ask, 0);
  const unit = inside ? daily * 0.06 / inside : 0;
  return {
    token,
    price: last?.price ?? found?.price ?? 1,
    at: last?.at ?? now.toISOString(),
    steps: raw.map(step => ({ bps: step.bps, bid: Math.round(step.bid * unit), ask: Math.round(step.ask * unit) })),
  };
}
