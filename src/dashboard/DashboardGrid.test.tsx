import { allByLabel, byLabel, click, cleanup, dataTransfer, dispatch, dragEvent, key, pointer, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { App } from '../App.tsx';
import { initialWorkspace } from '../workspace.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';

// Grade de 1080 px: 30 px por coluna. Sem medir a área visível (jsdom), o passo vertical é de 28 px.
const storageKey = 'eagle.workspace.v1';

const dashboardId = 'grid-test';

function seed(panels?: DashboardPanel[]) {
  const dashboard = { id: dashboardId, name: 'Grid Test', bookmarked: false, ...(panels ? { panels } : {}) };
  const initial = initialWorkspace();
  const state: Workspace = { ...initial, looseDashboards: [...initial.looseDashboards, dashboard], activeDashboardId: dashboard.id };
  localStorage.setItem(storageKey, JSON.stringify(state));
}

function savedPanels() {
  const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
  return state.looseDashboards.find(dashboard => dashboard.id === dashboardId)!.panels;
}

async function open() {
  await render(<App />);
  const grid = byLabel('Painéis de Grid Test');
  setBox(grid, 1080, 1012);
  return grid;
}

const catalogItem = (name: string) => [...document.getElementById('apps-catalog')!.querySelectorAll<HTMLButtonElement>('.apps-catalog-item')]
  .find(item => item.firstElementChild?.textContent === name)!;
const panelsIn = (grid: Element) => grid.querySelectorAll('.grid-panel');

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('grade do dashboard no Eagle', () => {
  it('começa vazia e cada clique no catálogo cria exatamente um painel, gravado na hora', async () => {
    seed();
    const grid = await open();
    assert.equal(panelsIn(grid).length, 0);
    const [toolbar, empty] = allByLabel('Add Apps');
    assert.ok(toolbar.closest('.topbar') && grid.contains(empty));

    await click(empty);
    assert.equal(empty.getAttribute('aria-expanded'), 'true');
    await click(catalogItem('Chart'));
    assert.equal(document.getElementById('apps-catalog'), null);
    assert.equal(panelsIn(grid).length, 1);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);

    await click(toolbar);
    await click(catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, 2);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart' }, { kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 }]);
  });

  it('arrastar do catálogo mostra a prévia e cria um painel ao soltar num destino válido', async () => {
    seed();
    const grid = await open();
    await click(allByLabel('Add Apps')[0]);
    const transfer = dataTransfer();
    const item = catalogItem('Alerts');
    await dispatch(item, dragEvent('dragstart', transfer));
    await dispatch(grid, dragEvent('dragover', transfer, 540, 280));
    assert.equal(grid.getAttribute('data-gesture'), 'add');
    assert.equal(grid.querySelector('.grid-preview')?.hasAttribute('data-invalid'), false);
    assert.equal(savedPanels(), undefined);

    await dispatch(grid, dragEvent('drop', transfer, 540, 280));
    transfer.dropEffect = 'copy';
    await dispatch(item, dragEvent('dragend', transfer));
    assert.equal(panelsIn(grid).length, 1);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'alerts', x: 15, y: 7, w: 6, h: 6 }]);
    assert.equal(document.getElementById('apps-catalog'), null);
  });

  it('soltar do catálogo num destino inválido não cria painel', async () => {
    const full = { id: 'full', kind: 'chart', x: 0, y: 0, w: 36, h: 36 };
    seed([full]);
    const grid = await open();
    await click(allByLabel('Add Apps')[0]);
    const transfer = dataTransfer();
    await dispatch(catalogItem('Chart'), dragEvent('dragstart', transfer));
    await dispatch(grid, dragEvent('dragover', transfer, 540, 280));
    assert.ok(grid.querySelector('.grid-preview[data-invalid]'));
    await dispatch(grid, dragEvent('drop', transfer, 540, 280));
    assert.deepEqual(savedPanels(), [full]);
  });

  it('move e redimensiona sem remontar o conteúdo; Esc preserva a disposição salva', async () => {
    const chart = { id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
    const list = { id: 'list', kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 };
    seed([chart, list]);
    const grid = await open();
    const saved = localStorage.getItem(storageKey);
    const content = byLabel('Chart', grid).querySelector('.grid-panel-placeholder');
    const move = byLabel('Mover Chart');

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 8, 10);
    assert.equal(byLabel('Watchlist', grid).getAttribute('data-state'), 'displaced');
    await pointer(move, 'pointermove', 10 + 30 * 20, 10);
    assert.equal(byLabel('Watchlist', grid).hasAttribute('data-state'), false);
    await key(move, 'Escape');
    await pointer(move, 'pointerup', 10 + 30 * 20, 10);
    assert.equal(localStorage.getItem(storageKey), saved);

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 20, 10 + 28 * 4);
    assert.equal(byLabel('Chart', grid).querySelector('.grid-panel-placeholder'), content);
    await pointer(move, 'pointerup', 10 + 30 * 20, 10 + 28 * 4);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 20, y: 4 }, list]);

    const edge = byLabel('Redimensionar Watchlist pela borda direita');
    await pointer(edge, 'pointerdown', 420, 100);
    await pointer(edge, 'pointermove', 420 + 30 * 2, 100);
    await pointer(edge, 'pointerup', 420 + 30 * 2, 100);
    const corner = byLabel('Redimensionar Watchlist pelo canto inferior direito');
    await pointer(corner, 'pointerdown', 480, 220);
    await pointer(corner, 'pointermove', 480 + 30 * 2, 220 + 28 * 3);
    await pointer(corner, 'pointerup', 480 + 30 * 2, 220 + 28 * 3);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 20, y: 4 }, { ...list, w: 10, h: 11 }]);
    assert.equal(byLabel('Chart', grid).querySelector('.grid-panel-placeholder'), content);
  });

  it('soltar um movimento sem espaço para o vizinho não grava', async () => {
    // A lista alta não cabe em nenhuma outra coluna livre, então a prévia fica inválida.
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }, { id: 'list', kind: 'watchlist', x: 8, y: 0, w: 6, h: 36 },
      { id: 'alerts', kind: 'alerts', x: 14, y: 0, w: 22, h: 36 }]);
    const grid = await open();
    const saved = localStorage.getItem(storageKey);
    const move = byLabel('Mover Chart');
    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 3, 10);
    assert.ok(grid.querySelector('.grid-preview[data-invalid]'));
    assert.equal(byLabel('Watchlist', grid).hasAttribute('data-state'), false);
    await pointer(move, 'pointerup', 10 + 30 * 3, 10);
    assert.equal(localStorage.getItem(storageKey), saved);
    assert.equal(grid.querySelector('.grid-preview'), null);
  });

  it('recarregar restaura os painéis, as posições e os tamanhos na mesma aba', async () => {
    seed();
    let grid = await open();
    await click(allByLabel('Add Apps')[1]);
    await click(catalogItem('Chart'));
    await click(allByLabel('Add Apps')[0]);
    await click(catalogItem('Alerts'));
    const corner = byLabel('Redimensionar Chart pelo canto inferior direito');
    await pointer(corner, 'pointerdown', 230, 210);
    await pointer(corner, 'pointermove', 230 + 30 * 4, 210 + 28 * 2);
    await pointer(corner, 'pointerup', 230 + 30 * 4, 210 + 28 * 2);
    const styles = () => [...panelsIn(grid)].map(panel => [panel.getAttribute('aria-label'), (panel as HTMLElement).style.cssText]);
    const before = styles();
    assert.equal(before.length, 2);

    await cleanup();
    grid = await open();
    assert.deepEqual(styles(), before);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 12, h: 10 }, { kind: 'alerts', x: 12, y: 0, w: 6, h: 6 }]);
  });
});
