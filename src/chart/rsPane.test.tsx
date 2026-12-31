// O painel da linha de RS acompanha o indicador, não a cobertura do benchmark. Sem cobertura — aqui um
// SPY listado depois do começo do gráfico, como quando se rola para trás ou a vela viva do benchmark
// atrasa — o painel era destruído e refeito, e `addPane` o devolvia no fim da pilha: ele piscava e
// descia para baixo do preço mesmo com `abovePrice` salvo.
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import ChartPanel from './ChartPanel.tsx';
import { Chart } from './engine/chart.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, newIndicator } from './chartSettings.ts';
import type { ChartSettings } from './chartSettings.ts';
import { ChartSyncGroup } from './chartSync.ts';
import { configureHistoryCache } from './historyPilot.ts';
import { configureLiveSessions } from './liveSession.ts';
import { chartService, settle } from '../../test/chartFlow.mjs';

type Service = ReturnType<typeof chartService>;

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

/** O painel com a linha de RS acima do preço, como fica para quem a arrastou para cima. */
async function openWithRs(service: Service, onSettings?: (settings: ChartSettings, apply: (next: ChartSettings) => void) => void) {
  mock.method(globalThis, 'fetch', service.fetch);
  const setTimes = mock.method(Chart.prototype, 'setTimes');
  const indicators: ChartSettings['indicators'] = [
    { ...newIndicator('rsline', 'rs'), abovePrice: true },
    newIndicator('volume', 'volume'),
  ];
  function Panel() {
    const [settings, setSettings] = useState<ChartSettings>({ ...DEFAULT_CHART, indicators });
    onSettings?.(settings, setSettings);
    return <ChartPanel symbol="AAPL" header={() => null} settings={settings} library={DEFAULT_CHART_LIBRARY}
      update={async patch => { setSettings(patch); return true; }} updateLibrary={() => {}} panelId="rs" syncGroup={new ChartSyncGroup()}
      views={{}} saveView={() => {}} />;
  }
  await render(<Panel />);
  await settle(service);
  return setTimes.mock.calls.at(-1)?.this as Chart;
}

/** Quantas séries cada painel tem, de cima para baixo: 3 é o RS (linha e duas médias), 1 o preço, 2 o volume. */
const shape = (chart: Chart) => chart.panes.map(pane => pane.series.length);
const notes = () => [...document.querySelectorAll('.chart-history-note [role=status]')].map(item => item.textContent).join(' | ');

describe('o painel da linha de RS', () => {
  it('restaura a proporção dos painéis de um template acima e abaixo do preço', async () => {
    const service = chartService();
    let saved!: ChartSettings;
    let apply!: (next: ChartSettings) => void;
    const chart = await openWithRs(service, (settings, set) => { saved = settings; apply = set; });
    await act(async () => {
      chart.moveSeparator(1, [80, 320, 80], 40);
      chart.emitPanes();
    });
    const template = structuredClone(saved);
    assert.equal(template.indicators[0].paneRatio, 4 * 120 / 280);
    assert.equal(template.indicators[1].paneRatio, 4 * 80 / 280);
    await act(async () => apply({ ...template, indicators: [] }));
    await act(async () => apply(template));
    assert.deepEqual(shape(chart), [3, 1, 2]);
    assert.deepEqual(chart.panes.map(pane => pane.options.ratio), [4 * 120 / 280, 4, 4 * 80 / 280]);
    const legacy = { ...template, indicators: template.indicators.map(item => ({ ...item, paneRatio: undefined })) };
    await act(async () => apply(legacy));
    assert.deepEqual(chart.panes.map(pane => pane.options.ratio), [1.25, 4, 1]);
    service.close();
  });

  it('fica acima do preço quando o benchmark cobre a janela', async () => {
    const service = chartService();
    const chart = await openWithRs(service);
    assert.deepEqual(shape(chart), [3, 1, 2], 'RS acima do preço, volume abaixo');
    assert.equal(notes(), '', 'sem aviso: o SPY cobre a janela');
    service.close();
  });

  it('mantém a linha de RS legível em um painel curto e ao redimensionar, sem mudar a escala manual', async () => {
    const service = chartService();
    const chart = await openWithRs(service);
    const rs = chart.panes[0];
    const { from, to } = chart.timeScale.visibleDataRange();
    const range = rs.series[0].minMax(from, to)!;
    const span = () => Math.abs(rs.priceToY(range.max) - rs.priceToY(range.min));
    assert.ok(span() >= rs.height * 0.76);
    rs.scale.stretch(0.8);
    const manual = rs.scale.signature();
    rs.scale.fit(range.min, range.max);
    assert.equal(rs.scale.signature(), manual);
    rs.scale.setAutoScale(true);
    for (const height of [50, 100, 160]) {
      rs.scale.setHeight(height);
      rs.scale.fit(range.min, range.max);
      assert.ok(Math.abs(span() - (height - 2 * Math.min(height * 0.12, 8))) < 0.001);
    }
    service.close();
  });

  it('continua acima do preço quando o benchmark não cobre a janela, com o aviso no lugar da linha', async () => {
    // O SPY só tem barras a partir de 20 de novembro; o gráfico começa em setembro.
    const service = chartService({ market: { listed: { SPY: '2026-11-20' } } });
    const chart = await openWithRs(service);
    assert.equal(notes(), 'RS Line unavailable for this range', 'o aviso explica a linha vazia');
    assert.deepEqual(shape(chart), [3, 1, 2], 'o painel fica, e no lugar onde foi posto');
    const values = chart.panes[0].series[0].data.map(item => (item as { value: number }).value);
    assert.ok(values.length > 0 && values.every(value => !Number.isFinite(value)), 'a linha fica vazia, sem valor inventado');
    service.close();
  });
});
