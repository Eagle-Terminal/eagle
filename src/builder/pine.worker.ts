import { builderPineMarket, type BuilderPineMarket } from '../chart/builderPineMarket.ts';
import type { Plan } from './pinePlan.ts';
import { runPine } from './pineRuntime.ts';

// Nenhum código do usuário é transformado em JavaScript. O worker recebe apenas a árvore validada.
self.onmessage = ({ data }: MessageEvent<{ plan: Plan; input: BuilderPineMarket }>) => {
  try {
    const { bars, market } = builderPineMarket(data.input);
    self.postMessage({ result: runPine(data.plan, bars, market) });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'Erro no cálculo.' });
  }
};
