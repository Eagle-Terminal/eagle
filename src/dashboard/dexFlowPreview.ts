/**
 * Fluxo de demonstração enquanto não há um indexador ligado: 30 dias de baldes de uma
 * hora por token, sempre os mesmos para o mesmo token e a mesma hora. A rede respira no
 * horário de Nova York e dá estouros de vez em quando, que é como o fluxo de verdade sai.
 */
import { DEX_TOKENS } from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';

const HOURS = 24 * 30;
const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 11);

/** Os baldes de uma hora do token, do mais velho para o mais novo. */
export function previewDexFlow(token: string, now: Date = new Date()): DexBucket[] {
  const found = DEX_TOKENS.find(item => item.symbol === token);
  const daily = found?.daily ?? 40_000_000;
  const base = found?.price ?? 10;
  const seed = hash(token);
  const start = Math.floor(now.getTime() / 3600_000) * 3600_000 - (HOURS - 1) * 3600_000;
  return Array.from({ length: HOURS }, (_, step) => {
    const time = start + step * 3600_000;
    const hour = new Date(time).getUTCHours();
    /* A sessão de Nova York concentra o giro; a madrugada esvazia. */
    const session = 0.45 + 0.85 * Math.max(0, Math.sin((hour - 6) / 24 * Math.PI * 2 + 1.2)) ** 2;
    const wave = 1 + 0.35 * Math.sin((step + seed) / 37) + 0.18 * Math.sin((step + seed) / 11);
    /* De tempos em tempos entra um caminhão: duas a quatro horas de giro muito acima do
       normal, que é o que a caixa de volume relativo existe para pegar. */
    const event = Math.floor((step + seed * 13) / 71);
    const into = (step + seed * 13) % 71;
    const span = 2 + (event * 5 + seed) % 3;
    const burst = into < span ? 1 + (2.2 + (event * 3 + seed) % 7 * 0.45) * (1 - into / span * 0.55) : 1;
    const volume = daily / 24 * session * wave * burst;
    /* O preço anda numa onda vizinha à do fluxo, não na mesma: às vezes os dois sobem
       juntos, às vezes o preço sobe enquanto o dinheiro sai — que é a divergência. */
    const price = base * (1 + 0.075 * Math.sin((step + seed) / 61) + 0.028 * Math.sin((step + seed * 2) / 17)
      + 0.009 * Math.sin(step / 5));
    /* O lado comprador ganha e perde força em ondas lentas, com um ruído por cima. */
    const tilt = 0.5 + 0.11 * Math.sin((step + seed * 3) / 53) + 0.05 * Math.sin((step + seed) / 7)
      + 0.03 * Math.sin(step / 2.3);
    return {
      at: new Date(time).toISOString(),
      buy: Math.round(volume * tilt),
      sell: Math.round(volume * (1 - tilt)),
      price,
    };
  });
}
