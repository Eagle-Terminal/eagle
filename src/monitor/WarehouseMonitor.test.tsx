import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SnapshotView, type Snapshot } from './WarehouseMonitor.tsx';

const base: Snapshot = {
  now: 1, mode: 'off', environment: 'production', rows: [], inventory: null, growth: null, capacity: { level: 'normal', percent: 9 },
  traffic: { pages: 0, pagesLastMinute: 0, perMinute: 60, totalPagesLastMinute: 0, sharedLimit: 180 },
};
const load = { id: 'initial-1', state: 'complete', startedAt: 1, finishedAt: 60_000, unresolved: 3, pages: 4000 };
const progress = { state: 'running', pages: 1, etaMs: null, cooldownMs: 0, remaining: 5, total: 9, held: 7, sessions: [], byStatus: { done: 4 }, failed: [] };
const text = (data: Partial<Snapshot>) => renderToStaticMarkup(<SnapshotView data={{ ...base, ...data }} page={0} change={() => {}}/>);

test('the panel tells the configured mode, what is running and the initial load apart', () => {
  for (const [data, ...expected] of [
    [{ load: null }, 'Modo configurado · Desligado', 'Sem execução', 'Carga inicial nunca executada'],
    [{ configured: 'initial', mode: 'initial', activity: 'working', progress, load: { ...load, state: 'active', finishedAt: null } },
      'Modo configurado · Carga inicial', 'Processando', 'initial-1 · Em andamento'],
    [{ configured: 'initial', mode: 'initial', activity: 'complete', progress, load }, 'Concluída', 'initial-1 · Concluída', '3 tarefas sem solução'],
    [{ configured: 'recurring', mode: 'recurring', activity: 'waiting', progress, load: { ...load, state: 'interrupted' } },
      'Modo configurado · Recorrente', 'Aguardando a próxima sessão', 'initial-1 · Interrompida', 'Reservadas à carga inicial 7'],
    [{ configured: 'invalid', activity: 'suspended', problem: 'capacity-missing' }, 'Inválido', 'Suspensa', 'EAGLE_WAREHOUSE_VOLUME_MB', 'Os gráficos continuam funcionando'],
    [{ activity: 'failed', problem: 'sqlite-10' }, 'Parada por erro', 'erro interno (sqlite-10)'],
    [{ unverified: 2, reviews: [{ symbol: 'CVX', kind: 'long-gap', at: 1_740_960_000, cut: 1, before_time: 1_646_006_400 }] },
      '2 séries com cobertura noturna a confirmar', 'CVX · lacuna longa · velas até 2022-02-28', 'servido desde 2025-03-03'],
  ] as [Partial<Snapshot>, ...string[]][]) {
    const shown = text(data);
    for (const part of expected) assert.ok(shown.includes(part), part);
  }
});

test('a load record that cannot be read is never shown as no load, nor as a suspension while work goes on', () => {
  const unread = { load: null, loadUnavailable: true, problem: 'load-unread' };
  for (const [activity, started] of [['off', 'Diagnóstico incompleto: '], ['working', 'Diagnóstico incompleto: '], ['suspended', 'Armazém suspenso: ']]) {
    const shown = text({ ...unread, activity });
    assert.ok(shown.includes(started + 'O registro da carga inicial não pôde ser lido.'), activity);
    assert.ok(shown.includes('Carga inicial sem confirmação'));
    assert.ok(!shown.includes('nunca executada'));
    assert.equal(shown.includes('Armazém suspenso'), activity === 'suspended');
  }
});

test('a service of an earlier version, without the newer fields, still renders', () => {
  const shown = text({ mode: 'recurring', progress });
  assert.ok(shown.includes('Ativa'));
  assert.ok(shown.includes('não informada por esta versão') && !shown.includes('nunca executada'));
});
