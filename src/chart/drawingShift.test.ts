// Segurar Shift ao desenhar: o segmento fica preso em 0°, 45° ou 90° a partir da ponta anterior.
import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { createChart, type Chart } from './engine/chart.ts';
import type { Anchor, ToolId } from './engine/index.ts';

const context = new Proxy({ canvas: document.createElement('canvas') } as Record<string | symbol, unknown>, {
  get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
    typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => context;
const nextFrames = () => new Promise(resolve => setTimeout(resolve, 60));
const bars = Array.from({ length: 400 }, (_, i) => ({ time: 1_700_000_000 + i * 86400, open: 100, high: 104, low: 97, close: 101, volume: 10 }));

const SHIFT = { ctrl: false, shift: true };
const PLAIN = { ctrl: false, shift: false };

afterEach(() => document.body.replaceChildren());

async function setup() {
  const el = document.createElement('div');
  const box = { left: 0, top: 0, width: 1000, height: 500 };
  el.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, right: box.width, bottom: box.height, toJSON() {} });
  document.body.append(el);
  const chart = createChart(el);
  const price = chart.addPane({ ratio: 4 }).addSeries('candlestick', {}, 0);
  chart.setTimes(bars.map(bar => bar.time));
  price.setData(bars);
  chart.resetView();
  await nextFrames();
  return chart;
}

/** Desenha de ponta a ponta e devolve as âncoras do desenho criado, em pixels e em dados. */
function draw(chart: Chart, tool: ToolId, from: [number, number], to: [number, number], mods = SHIFT) {
  chart.drawings.setTool(tool);
  chart.drawings.pointerDown(from[0], from[1], PLAIN);
  chart.drawings.pointerMove(to[0], to[1], mods);
  chart.drawings.pointerDown(to[0], to[1], mods);
  chart.drawings.pointerUp();
  const drawing = chart.drawings.drawings().at(-1)!;
  const view = chart.view(chart.drawings.pane!);
  return {
    drawing,
    anchors: drawing.anchors,
    pixels: drawing.anchors.map((a: Anchor) => ({ x: view.timeToX(a.time), y: view.priceToY(a.price) })),
  };
}

describe('the Shift key while a drawing is being made', () => {
  it('holds a nearly flat segment exactly horizontal, and a steep one exactly vertical', async () => {
    const chart = await setup();
    // 200 px à direita e 30 abaixo: 8,5°, mais perto de 0 que de 45
    const flat = draw(chart, 'trendline', [200, 200], [400, 230]);
    assert.equal(flat.anchors[1].price, flat.anchors[0].price, 'o preço das duas pontas');
    assert.notEqual(flat.anchors[1].time, flat.anchors[0].time, 'a linha anda no tempo');
    assert.equal(flat.pixels[1].y, flat.pixels[0].y, 'a mesma altura na tela');

    // 20 px à direita e 200 abaixo: 84°, mais perto de 90
    const steep = draw(chart, 'trendline', [200, 100], [220, 300]);
    assert.equal(steep.anchors[1].time, steep.anchors[0].time, 'o tempo das duas pontas');
    assert.notEqual(steep.anchors[1].price, steep.anchors[0].price, 'a linha anda no preço');
    chart.destroy();
  });

  it('holds a middling segment at 45 degrees, within the bar it has to land on', async () => {
    const chart = await setup();
    const { pixels } = draw(chart, 'trendline', [200, 150], [400, 330]);
    const [a, b] = pixels;
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    // o x mora no centro de uma barra, então o 45° vale até meio espaçamento
    const slack = chart.timeScale.spacing;
    assert.ok(dx > 0 && dy > 0, `${dx} × ${dy}`);
    assert.ok(Math.abs(dy - dx) <= slack, `inclinação de ${dy}/${dx}, folga de ${slack}`);
    chart.destroy();
  });

  it('leaves the segment crooked without it, and straightens the channels and the arrow too', async () => {
    const chart = await setup();
    const loose = draw(chart, 'trendline', [200, 200], [400, 230], PLAIN);
    assert.notEqual(loose.anchors[1].price, loose.anchors[0].price, 'sem Shift a linha fica torta');

    for (const tool of ['arrow', 'ray', 'extendedLine', 'infoLine', 'measure'] as ToolId[]) {
      const line = draw(chart, tool, [200, 200], [400, 230]);
      assert.equal(line.anchors[1].price, line.anchors[0].price, tool + ' não ficou reta');
    }
    // o canal é de três cliques: o Shift prende a base, a largura vem depois sem trava
    chart.drawings.setTool('parallelChannel');
    chart.drawings.pointerDown(200, 200, PLAIN);
    chart.drawings.pointerMove(400, 230, SHIFT);
    chart.drawings.pointerDown(400, 230, SHIFT);
    chart.drawings.pointerMove(400, 320, SHIFT);
    chart.drawings.pointerDown(400, 320, SHIFT);
    chart.drawings.pointerUp();
    const channel = chart.drawings.drawings().at(-1)!;
    assert.equal(channel.anchors[1].price, channel.anchors[0].price, 'a base do canal não ficou reta');
    assert.notEqual(channel.anchors[2].price, channel.anchors[0].price, 'a largura do canal continua livre');
    chart.destroy();
  });

  it('straightens a line that is already drawn when its end is dragged', async () => {
    const chart = await setup();
    const { drawing, anchors, pixels } = draw(chart, 'trendline', [200, 200], [400, 260], PLAIN);
    assert.notEqual(anchors[1].price, anchors[0].price, 'nasceu torta');
    // a ponta já está selecionada: pega a alça onde ela está e arrasta com o Shift
    const held = chart.drawings.pointerDown(pixels[1].x, pixels[1].y, PLAIN);
    assert.ok(held, 'a alça da ponta não foi encontrada');
    chart.drawings.pointerMove(pixels[1].x + 60, pixels[1].y + 12, SHIFT);
    chart.drawings.pointerUp();
    // a alça refaz o preço a partir do y, então a conta fecha na tela, não no último bit do float
    const view = chart.view(chart.drawings.pane!);
    const [a, b] = drawing.anchors.map((p: Anchor) => view.priceToY(p.price));
    assert.ok(Math.abs(b - a) < 0.01, `o Shift não endireitou a ponta arrastada: ${a} e ${b}`);
    assert.notEqual(drawing.anchors[1].time, drawing.anchors[0].time, 'a ponta andou no tempo');
    chart.destroy();
  });
});
