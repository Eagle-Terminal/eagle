import { useLayoutEffect, useMemo, useState } from 'react';
import type { BuilderPineMarket } from '../chart/builderPineMarket.ts';
import type { Plan } from './pinePlan.ts';
import { createPineJobs, type PineResponse } from './pineJobs.ts';

export type RuntimeStatus = { pending: boolean; error?: string; logs?: string[] };

const jobs = (input: BuilderPineMarket) => createPineJobs((plan, finish) => {
  let worker: Worker | undefined;
  let deadline: number | undefined;
  const delay = window.setTimeout(() => {
    try {
      worker = new Worker(new URL('./pine.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<PineResponse>) => finish(event.data);
      worker.onerror = () => finish({ error: 'Erro ao executar o script isolado.' });
      deadline = window.setTimeout(() => finish({ error: 'Tempo de execução excedido (5 s).' }), 5000);
      // Guarde a janela máxima de pares para que ampliar o histórico não exija outra execução.
      if (plan.outputs.some(output=>output.widget?.kind==='scatter')) {
        plan = {...plan,outputs:plan.outputs.map(output=>output.widget?.kind==='scatter'
          ? {...output,widget:{...output.widget,length:200}} : output)};
      }
      worker.postMessage({ plan, input });
    } catch {
      finish({ error: 'Worker indisponível. A execução isolada requer um navegador compatível.' });
    }
  }, 170);
  return () => {
    window.clearTimeout(delay);
    window.clearTimeout(deadline);
    worker?.terminate();
  };
});

export function usePine(code: string, plan: Plan | undefined, input: BuilderPineMarket, report?: (status: RuntimeStatus) => void) {
  const subscribe = useMemo(() => jobs(input), [input]);
  const [last, setLast] = useState<PineResponse & { code: string; subscribe: typeof subscribe }>();
  useLayoutEffect(() => {
    if (!plan) {
      report?.({ pending: false });
      return;
    }
    report?.({ pending: true });
    return subscribe(code, plan, response => {
      setLast({ code, subscribe, ...response });
      report?.({ pending: false, error: response.error });
    });
  }, [code, plan, report, subscribe]);
  return plan && code === last?.code && last?.subscribe === subscribe ? last : undefined;
}
