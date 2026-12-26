import { byLabel, click, cleanup, key, pointer, render, setBox } from '../../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { ExampleGrid, type ExamplePanel } from './ExampleGrid.tsx';
import { act } from 'react';

// Grade de 1080 px: 30 px por coluna. Sem medir a área visível, o passo vertical é de 28 px.
const list: ExamplePanel = { id: 'list', title: 'List', x: 0, y: 0, w: 10, h: 36 };
const chart: ExamplePanel = { id: 'chart', title: 'Chart', x: 10, y: 0, w: 20, h: 18 };

async function setup(initial: ExamplePanel[]) {
  const onSave = mock.fn((_panels: ExamplePanel[]) => {});
  const { container } = await render(<ExampleGrid initial={initial} onSave={onSave} />);
  const grid = byLabel('Grid', container);
  setBox(grid, 1080, 1012);
  return { container, grid, onSave };
}

const savedOnce = (onSave: ReturnType<typeof mock.fn>, expected: unknown) => {
  assert.equal(onSave.mock.callCount(), 1);
  assert.deepEqual(onSave.mock.calls[0].arguments[0], expected);
};

const addButton = (container: HTMLElement) => [...container.querySelectorAll('button')].find(button => button.textContent === 'Add app')!;

afterEach(cleanup);

describe('motor da grade, pelo exemplo', () => {
  it('move pelo cabeçalho, mostra a prévia e grava uma vez ao soltar', async () => {
    const { grid, onSave } = await setup([list, chart]);
    const move = byLabel('Move Chart');
    await pointer(move, 'pointerdown', 400, 10);
    await pointer(move, 'pointermove', 400, 10 + 28 * 18);
    assert.equal(grid.getAttribute('data-gesture'), 'move');
    assert.equal(byLabel('Chart', grid).getAttribute('data-state'), 'origin');
    assert.equal(onSave.mock.callCount(), 0);
    await pointer(move, 'pointerup', 400, 10 + 28 * 18);
    savedOnce(onSave, [list, { ...chart, y: 18 }]);
  });

  it('posição inválida não desloca vizinhos e não grava', async () => {
    const { grid, onSave } = await setup([list, { ...chart, w: 26, h: 36 }]);
    const move = byLabel('Move List');
    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 100, 10);
    assert.ok(grid.querySelector('[data-invalid]'));
    assert.equal(byLabel('Chart', grid).hasAttribute('data-state'), false);
    await pointer(move, 'pointerup', 100, 10);
    assert.equal(onSave.mock.callCount(), 0);
  });

  it('acompanha o ponteiro dentro da célula e grava só a linha inteira ao soltar', async () => {
    const { grid, onSave } = await setup([list, chart]);
    const edge = byLabel('Resize Chart s');
    const height = () => byLabel('Chart', grid).style.height;
    await pointer(edge, 'pointerdown', 400, 500);
    for (const delta of [6, 12, 8, 20]) {
      await pointer(edge, 'pointermove', 400, 500 + delta);
      assert.equal(height(), (496 + delta) + 'px');
      assert.equal(onSave.mock.callCount(), 0);
    }
    await pointer(edge, 'pointerup', 400, 520);
    savedOnce(onSave, [list, { ...chart, h: 19 }]);
    assert.equal(height(), '524px');
  });

  it('redimensionar empurra o vizinho e trava no mínimo dele', async () => {
    const { grid, onSave } = await setup([list, { ...chart, w: 26, h: 36 }]);
    const edge = byLabel('Resize List e');
    await pointer(edge, 'pointerdown', 300, 400);
    await pointer(edge, 'pointermove', 360, 400);
    assert.equal(byLabel('Chart', grid).getAttribute('data-state'), 'displaced');
    await pointer(edge, 'pointermove', 1050, 400);
    await pointer(edge, 'pointerup', 1050, 400);
    // Com o gráfico no mínimo de 3 colunas, a lista para em 33.
    savedOnce(onSave, [{ ...list, w: 33 }, { ...chart, x: 33, w: 3, h: 36 }]);
  });

  it('volta à grade após quadros lentos e cancela a prévia sem gravar', async t => {
    const { grid, onSave } = await setup([list, chart]);
    let frame: FrameRequestCallback;
    t.mock.method(window, 'requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 42; });
    const edge = byLabel('Resize Chart s');
    await pointer(edge, 'pointerdown', 400, 500);
    for (const [i, delta] of [6, 8, 10, 12].entries()) {
      await pointer(edge, 'pointermove', 400, 500 + delta);
      await act(async () => frame(i * 35));
      assert.equal(byLabel('Chart', grid).style.height, (i < 2 ? 496 + delta : 496) + 'px');
    }
    await key(edge, 'Escape');
    await pointer(edge, 'pointerup', 400, 530);
    assert.equal(onSave.mock.callCount(), 0);
  });

  it('redimensionar com o ponteiro fora da área não cancela: soltar lá fora grava no limite da grade', async () => {
    const { grid, onSave } = await setup([list, chart]);
    setBox(grid.parentElement!, 1080, 1012);
    const edge = byLabel('Resize Chart s');
    await pointer(edge, 'pointerdown', 400, 500);
    await pointer(edge, 'pointermove', 400, 1400);
    assert.equal(byLabel('Chart', grid).getAttribute('data-state'), 'resize');
    await pointer(edge, 'pointerup', 400, 1500);
    savedOnce(onSave, [list, { ...chart, h: 36 }]);
  });

  it('o vão entre painéis fica metade em cada lado, também no topo e no fim da grade', async () => {
    const { grid } = await setup([list, chart]);
    const box = (element: HTMLElement) => ({ top: element.style.top, height: element.style.height });
    // 36 linhas de 28 px: o painel de altura cheia termina 4 px antes do fim da grade.
    assert.equal(grid.style.height, '1008px');
    assert.deepEqual(box(byLabel('List', grid)), { top: '4px', height: '1000px' });
    assert.deepEqual(box(byLabel('Chart', grid)), { top: '4px', height: '496px' });
  });

  it('Esc cancela o gesto sem gravar', async () => {
    const { grid, onSave } = await setup([list, chart]);
    const move = byLabel('Move Chart');
    await pointer(move, 'pointerdown', 400, 10);
    await pointer(move, 'pointermove', 400, 10 + 28 * 18);
    await key(move, 'Escape');
    assert.equal(grid.hasAttribute('data-gesture'), false);
    await pointer(move, 'pointerup', 400, 10 + 28 * 18);
    assert.equal(onSave.mock.callCount(), 0);
  });

  it('setas movem pelo teclado, uma célula por vez', async () => {
    const { onSave } = await setup([list, chart]);
    await key(byLabel('Move Chart'), 'ArrowDown');
    savedOnce(onSave, [list, { ...chart, y: 1 }]);
  });

  it('adicionar usa o primeiro vão; sem vão, divide o maior painel', async () => {
    const first = await setup([list, chart]);
    await click(addButton(first.container));
    // De cima para baixo, o primeiro vão de 6×6 é a faixa livre à direita do gráfico.
    assert.partialDeepStrictEqual(first.onSave.mock.calls.at(-1)!.arguments[0].at(-1), { x: 30, y: 0, w: 6, h: 6 });
    await cleanup();

    const full = { ...chart, w: 26, h: 36 };
    const second = await setup([list, full]);
    await click(addButton(second.container));
    const saved = second.onSave.mock.calls.at(-1)!.arguments[0];
    assert.deepEqual(saved.slice(0, 2), [list, { ...full, h: 18 }]);
    assert.partialDeepStrictEqual(saved[2], { x: 10, y: 18, w: 26, h: 18 });
  });
});
