import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  flatFrame, globeFrame, projectFlat, projectGlobe, shapeRing, unprojectGlobe, unwrapRing,
} from './worldProjection.ts';

const perto = (value: number, target: number, margin = 0.5) =>
  assert.ok(Math.abs(value - target) <= margin, `${value} não está perto de ${target}`);

test('o mapa plano põe o meridiano zero no meio e o polo no topo', () => {
  const frame = flatFrame(800, 400);
  assert.deepEqual([frame.w, frame.h], [800, 400]);
  const middle = projectFlat(0, 0, frame);
  perto(middle.x, 400);
  perto(middle.y, 200);
  perto(projectFlat(-180, 90, frame).x, 0);
  perto(projectFlat(-180, 90, frame).y, 0);
  perto(projectFlat(180, -90, frame).x, 800);
  perto(projectFlat(180, -90, frame).y, 400);
});

test('o mapa plano cobre a caixa inteira, sem faixa preta sobrando', () => {
  /* Caixa larga: a largura manda e o que sobra de altura sai cortado nos polos. */
  const wide = flatFrame(1000, 300);
  assert.deepEqual([wide.w, wide.h], [1000, 500]);
  perto(wide.x, 0);
  perto(wide.y, -100);
  /* Caixa alta: a altura manda e o corte vai para o Pacífico, nas duas pontas. */
  const tall = flatFrame(400, 600);
  assert.deepEqual([tall.w, tall.h], [1200, 600]);
  perto(tall.x, -400);
  perto(tall.y, 0);
  /* Em qualquer caixa, nunca sobra borda: a moldura começa antes e termina depois. */
  for (const [width, height] of [[800, 400], [973, 475], [300, 700], [120, 60]]) {
    const frame = flatFrame(width, height);
    assert.ok(frame.x <= 0 && frame.y <= 0, `${width}x${height} deixou canto vazio`);
    assert.ok(frame.x + frame.w >= width && frame.y + frame.h >= height,
      `${width}x${height} não chegou ao fim da caixa`);
  }
});

test('o globo põe no centro a longitude que está girada para nós', () => {
  const frame = globeFrame(400, 400, -40, 0);
  const middle = projectGlobe(-40, 0, frame);
  perto(middle.x, 200);
  perto(middle.y, 200);
  assert.equal(middle.front, true);
  /* Um quarto de volta para o lado cai na borda, e não passa dela. */
  const edge = projectGlobe(50, 0, frame);
  perto(edge.x, 200 + frame.r, 1);
  perto(edge.y, 200);
});

test('o outro lado do planeta não se desenha', () => {
  const frame = globeFrame(400, 400, 0, 0);
  assert.equal(projectGlobe(0, 0, frame).front, true);
  assert.equal(projectGlobe(180, 0, frame).front, false);
  assert.equal(projectGlobe(120, 0, frame).front, false);
  assert.equal(projectGlobe(80, 0, frame).front, true);
});

test('a inclinação traz o polo norte para dentro da vista', () => {
  const flat = globeFrame(400, 400, 0, 0);
  const edge = projectGlobe(0, 90, flat);
  perto(edge.y, 200 - flat.r, 1);
  perto(edge.x, 200);
  const tipped = globeFrame(400, 400, 0, 25);
  const inside = projectGlobe(0, 90, tipped);
  assert.equal(inside.front, true);
  assert.ok(inside.y > 200 - tipped.r, 'e desce da borda para dentro do disco');
  assert.ok(inside.y < 200, 'sem passar da metade de cima');
});

test('o ponto da tela volta a ser longitude e latitude', () => {
  const frame = globeFrame(400, 400, -35, 18);
  for (const [lon, lat] of [[-35, 18], [-10, 40], [-60, -20], [0, 0]]) {
    const point = projectGlobe(lon, lat, frame);
    const back = unprojectGlobe(point.x, point.y, frame);
    assert.ok(back, `${lon},${lat} devia cair na esfera`);
    perto(back[0], lon, 0.2);
    perto(back[1], lat, 0.2);
  }
  assert.equal(unprojectGlobe(10, 10, frame), undefined, 'o canto da caixa está fora da esfera');
});

test('o país que cruza a linha de data não vira faixa atravessando o mapa', () => {
  const frame = flatFrame(360, 180);
  /* Uma Rússia de brinquedo: começa em 170 e termina em -170, passando por 180. */
  const ring = [170, 60, 175, 60, -175, 60, -170, 55, 170, 55];
  const pieces = unwrapRing(ring, frame);
  assert.equal(pieces.length, 2, 'sai o corpo e a ponta do outro lado');
  for (const piece of pieces) {
    const xs = piece.filter((_, at) => at % 2 === 0);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 100, 'e nenhum pedaço cobre o mundo inteiro');
  }
});

test('o anel do globo sai sem os pontos de trás, e some quando o país todo está atrás', () => {
  const frame = globeFrame(400, 400, 0, 0);
  const across = shapeRing([-10, 0, 10, 0, 170, 0, -170, 0], frame);
  assert.equal(across.length, 0, 'dois pontos visíveis não fazem um país');
  const behind = shapeRing([170, 0, 175, 5, 178, -5], frame);
  assert.equal(behind.length, 0);
  const front = shapeRing([-10, 0, 10, 0, 10, 10, -10, 10], frame);
  assert.equal(front.length, 1);
  assert.equal(front[0].length, 8);
});

test('o passo maior pula pontos sem perder o país', () => {
  const frame = globeFrame(400, 400, 0, 0);
  /* Um país redondinho em volta do meridiano zero, com vinte pontos. */
  const ring = Array.from({ length: 40 }, (_, at) => {
    const angle = Math.floor(at / 2) / 20 * Math.PI * 2;
    return at % 2 ? 8 * Math.sin(angle) : 12 * Math.cos(angle);
  });
  const full = shapeRing(ring, frame, 1)[0];
  const half = shapeRing(ring, frame, 2)[0];
  assert.ok(full.length > half.length);
  assert.equal(half.length, Math.ceil(full.length / 2 / 2) * 2);
  /* O desenho rápido começa no mesmo canto do desenho inteiro. */
  assert.deepEqual(half.slice(0, 2), full.slice(0, 2));
});

test('o passo maior também vale para o mapa plano, e a volta ao mundo continua partida', () => {
  const frame = flatFrame(360, 180);
  const ring = [170, 60, 172, 61, 175, 60, 178, 59, -178, 58, -175, 57, -170, 55, 170, 55];
  assert.equal(unwrapRing(ring, frame, 1).length, 2);
  assert.equal(unwrapRing(ring, frame, 2).length, 2);
  assert.ok(unwrapRing(ring, frame, 2)[0].length < unwrapRing(ring, frame, 1)[0].length);
});

/** Os pontos de um traço, em pares, com a distância de cada um ao centro do globo. */
const raios = (piece: number[], frame: ReturnType<typeof globeFrame>) => {
  const out: number[] = [];
  for (let at = 0; at < piece.length; at += 2) {
    out.push(Math.hypot(piece[at] - frame.cx, piece[at + 1] - frame.cy));
  }
  return out;
};

test('país que mergulha no horizonte volta pela borda, e não em linha reta', () => {
  const frame = globeFrame(400, 400, 0, 0);
  /* Começa atrás, aparece, mergulha de novo e volta: dois buracos para a borda fechar. */
  const ring = [
    170, 20,
    -60, 20, -40, 20, -20, 20,
    150, 20,
    10, 0, 30, 0, 50, 0,
    175, 10,
  ];
  const [piece, ...resto] = shapeRing(ring, frame);
  assert.equal(resto.length, 0, 'a borda costura os trechos num contorno só');
  const voltas = raios(piece, frame);
  assert.ok(Math.max(...voltas) <= frame.r + 0.5, 'nada escapa da bola');
  /* O que fecha o buraco é um arco: muitos pontos na beirada, não dois. */
  assert.ok(voltas.filter(raio => raio > frame.r - 0.5).length >= 8);
});

test('o trecho que termina no fim do anel continua no começo', () => {
  const frame = globeFrame(400, 400, 0, 0);
  /* O anel começa e termina à vista, com os fundos no meio: isso é um contorno só. */
  const ring = [-20, 0, 0, 0, 20, 0, 150, 0, 170, 0, -160, 0, -40, 0, -30, 5];
  const pieces = shapeRing(ring, frame);
  assert.equal(pieces.length, 1);
  const dentro = raios(pieces[0], frame).filter(raio => raio < frame.r - 1);
  assert.equal(dentro.length, 5, 'os cinco pontos da frente, numa volta só');
});

test('um país inteiro à vista não ganha beirada nenhuma', () => {
  const frame = globeFrame(400, 400, 0, 0);
  const pieces = shapeRing([-10, 0, 10, 0, 10, 10, -10, 10], frame);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].length, 8);
});
