import { render, cleanup } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { SeasonalityControls, SeasonalityStyleSetting, Seasonality } from './Seasonality.tsx';
import { WatchlistSeasonalityControls, WatchlistSeasonality } from './WatchlistSeasonality.tsx';

afterEach(cleanup);

it('as listas de mês e de estilo servem o painel inteiro', async () => {
  const screen = await render(<><SeasonalityControls settings={{ month: 12 }} onSettings={() => {}} />
    <SeasonalityStyleSetting settings={{ month: 12 }} onSettings={() => {}} />
    <Seasonality settings={{ month: 12, ticker: 'SPY' }} closes={{ '2026-01-02': 100, '2026-01-05': 101 }} /></>);
  const mes = screen.container.querySelector('select[aria-label="Intra-month month"]') as HTMLSelectElement;
  assert.equal(mes.options.length, 13);
  assert.equal(mes.options[0].textContent, 'All months');
  assert.equal(mes.options[12].textContent, 'December');
  const estilo = screen.container.querySelector('select[aria-label="Chart"]') as HTMLSelectElement;
  assert.deepEqual([...estilo.options].map(o => o.textContent), ['Bars', 'Line']);
  assert.equal(screen.container.querySelectorAll('.seasonality .seasonality-chart').length, 5);
});

it('a fileira da watchlist segue as escolhas da barra de cima', async () => {
  const screen = await render(<><WatchlistSeasonalityControls settings={{ model: 'intra-month', size: 'Large', count: 3 }} change={() => {}} />
    <WatchlistSeasonality symbols={['SPY', 'QQQ']} selected={null} settings={{ model: 'intra-month', size: 'Large', count: 3 }} /></>);
  const rotulos = [...screen.container.querySelectorAll('[aria-label="Seasonality controls"] label')].map(l => l.firstChild?.textContent?.trim());
  assert.deepEqual(rotulos, ['Chart', 'Month', 'Chart type', 'Layout', 'Columns', 'Chart size']);
  const grade = screen.container.querySelector('.watch-seasonality-grid') as HTMLElement;
  assert.equal(grade.dataset.size, 'Large');
  assert.equal(grade.style.getPropertyValue('--chart-tracks'), '3');
  assert.equal(grade.querySelectorAll('.watch-seasonality-card').length, 2);
  assert.equal(grade.querySelectorAll('button').length, 0, 'o gráfico não é clicável');
});
