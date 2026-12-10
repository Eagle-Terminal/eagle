/**
 * As duas maneiras de botar um ponto do globo numa tela: a esfera vista de fora, que é
 * a projeção ortográfica, e o retângulo de sempre, que é a equirretangular. As duas são
 * função pura de longitude e latitude — quem desenha é o painel, quem decide onde o
 * ponto cai é aqui.
 */
const RAD = Math.PI / 180;

export type GlobeFrame = {
  kind: 'globe';
  cx: number;
  cy: number;
  r: number;
  /** Longitude que fica no meio da tela, em graus. */
  spin: number;
  /** Quanto o polo norte se inclina na nossa direção, em graus. */
  tilt: number;
};

export type FlatFrame = { kind: 'flat'; x: number; y: number; w: number; h: number };
export type MapFrame = GlobeFrame | FlatFrame;

/** A esfera maior que cabe na caixa, com uma folga para o brilho da atmosfera. */
export function globeFrame(width: number, height: number, spin: number, tilt: number): GlobeFrame {
  const r = Math.max(8, Math.min(width, height) / 2 - 10);
  return { kind: 'globe', cx: width / 2, cy: height / 2, r, spin, tilt };
}

/**
 * O retângulo de duas por uma que cobre a caixa, centrado. Cobre, não cabe: o mapa
 * nunca deixa faixa preta em cima e embaixo. O que sobra de um lado sai da moldura e
 * fica cortado — em caixa larga some o gelo dos polos, em caixa alta some um pedaço do
 * Pacífico, e os dois são o que menos faz falta num mapa de bolsa. O arrasto alcança
 * o que ficou de fora.
 */
export function flatFrame(width: number, height: number): FlatFrame {
  const w = Math.max(width, height * 2);
  const h = w / 2;
  return { kind: 'flat', x: (width - w) / 2, y: (height - h) / 2, w, h };
}

export type Projected = { x: number; y: number; front: boolean };

export function projectGlobe(lon: number, lat: number, frame: GlobeFrame): Projected {
  const l = (lon - frame.spin) * RAD;
  const p = lat * RAD;
  const t = frame.tilt * RAD;
  const cosp = Math.cos(p);
  const sinp = Math.sin(p);
  const cosl = Math.cos(l);
  const cost = Math.cos(t);
  const sint = Math.sin(t);
  return {
    x: frame.cx + frame.r * cosp * Math.sin(l),
    y: frame.cy - frame.r * (sinp * cost - cosp * cosl * sint),
    /* Atrás do horizonte não se desenha: é o outro lado do planeta. */
    front: cosp * cosl * cost + sinp * sint > 0,
  };
}

export const projectFlat = (lon: number, lat: number, frame: FlatFrame): Projected => ({
  x: frame.x + (lon + 180) / 360 * frame.w,
  y: frame.y + (90 - lat) / 180 * frame.h,
  front: true,
});

export const project = (lon: number, lat: number, frame: MapFrame): Projected =>
  frame.kind === 'globe' ? projectGlobe(lon, lat, frame) : projectFlat(lon, lat, frame);

/** Ângulo de um ponto da tela visto do centro do globo, com o zero à direita. */
const aim = (x: number, y: number, frame: GlobeFrame) => Math.atan2(y - frame.cy, x - frame.cx);

/** O mesmo ângulo trazido para a volta de zero a duas vezes pi. */
const turn = (angle: number) => ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

/**
 * A borda do globo entre dois ângulos, pelo caminho curto.
 *
 * Quem some pelo horizonte tem de voltar pela borda, não em linha reta. A reta corta a
 * bola e deixa o país com um fim chato e horizontal, com um vazio entre ele e a beirada
 * — era o que aparecia em cima do globo à menor inclinação, porque a Rússia passa por
 * trás do polo e voltava cortada a régua.
 *
 * Curto sempre, e de propósito. Dar a volta pelo outro lado só faria sentido para um
 * contorno cujo pedaço escondido desse mais de meia volta no horizonte, e país nenhum
 * faz isso: a Antártida, que é a que chega perto, ou está inteira à vista quando se
 * olha o polo sul, ou volta rente à borda de baixo, que é o caminho curto. Escolher o
 * lado pelos pontos escondidos, que é o que parece mais fino, custa caro quando eles não
 * dizem nada: um país pequeno rente à borda entra e sai quase no mesmo ângulo e qualquer
 * ruído manda dar a volta inteira — e a volta inteira pinta o planeta com uma cor só.
 * Errar para o lado curto, no pior caso, deixa de preencher uma lasca.
 */
function limbArc(out: number[], frame: GlobeFrame, from: number, to: number) {
  const ahead = turn(to - from);
  const sweep = ahead <= Math.PI ? ahead : ahead - Math.PI * 2;
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));
  for (let at = 0; at <= steps; at += 1) {
    const angle = from + (sweep * at) / steps;
    out.push(frame.cx + frame.r * Math.cos(angle), frame.cy + frame.r * Math.sin(angle));
  }
}

/**
 * O anel projetado no globo, com o que está atrás do horizonte trocado pela borda.
 *
 * Os pontos virados para nós saem como estão. Cada buraco — o trecho que passou pelos
 * fundos — vira um arco rente à borda, do ponto onde o país mergulhou até onde ele
 * voltou, pelo lado para onde apontam os pontos escondidos. Assim um país cortado pelo
 * horizonte termina acompanhando a curva do planeta, que é o que o olho espera, e o
 * preenchimento nunca atravessa a bola de um lado ao outro.
 */
export function projectRing(ring: number[], frame: GlobeFrame, stride = 1): number[][] {
  const step = Math.max(1, stride) * 2;
  const xs: number[] = [];
  const ys: number[] = [];
  const front: boolean[] = [];
  let seen = 0;
  for (let i = 0; i < ring.length; i += step) {
    const point = projectGlobe(ring[i], ring[i + 1], frame);
    xs.push(point.x);
    ys.push(point.y);
    front.push(point.front);
    if (point.front) seen += 1;
  }
  const count = front.length;
  /* Menos de três pontos à vista não fazem um país: é o país inteiro do outro lado. */
  if (seen < 3) return [];
  const out: number[] = [];
  if (seen === count) {
    for (let at = 0; at < count; at += 1) out.push(xs[at], ys[at]);
    return [out];
  }
  /* Começa onde o país reaparece, para que todo buraco tenha uma entrada e uma saída. */
  let start = 0;
  while (!(front[start] && !front[(start + count - 1) % count])) start += 1;
  for (let k = 0; k < count; k += 1) {
    const at = (start + k) % count;
    if (front[at]) {
      out.push(xs[at], ys[at]);
      continue;
    }
    if (!front[(at + count - 1) % count]) continue;
    /* Entrou num buraco: acha onde ele termina e volta pela borda. */
    let end = at;
    while (!front[end]) end = (end + 1) % count;
    const before = (at + count - 1) % count;
    limbArc(out, frame, aim(xs[before], ys[before], frame), aim(xs[end], ys[end], frame));
  }
  return out.length >= 6 ? [out] : [];
}

/**
 * O anel no mapa plano, resolvido o problema da linha de data: a Rússia vai de 180 a
 * -180 no meio do caminho, e desenhada crua ela vira uma faixa atravessando o mundo
 * inteiro. A longitude é desembrulhada — cada ponto fica perto do anterior, mesmo que
 * passe de 180 — e o país que escapou da moldura é desenhado de novo do outro lado,
 * que é como a Chukotka aparece na ponta esquerda enquanto o corpo fica na direita.
 */
export function unwrapRing(ring: number[], frame: FlatFrame, stride = 1): number[][] {
  const lons: number[] = [];
  const lats: number[] = [];
  const step = Math.max(1, stride) * 2;
  let previous = ring[0];
  for (let i = 0; i < ring.length; i += step) {
    let lon = ring[i];
    while (lon - previous > 180) lon -= 360;
    while (lon - previous < -180) lon += 360;
    lons.push(lon);
    lats.push(ring[i + 1]);
    previous = lon;
  }
  const pieces: number[][] = [];
  const emit = (shift: number) => {
    const out: number[] = [];
    for (let at = 0; at < lons.length; at += 1) {
      const point = projectFlat(lons[at] + shift, lats[at], frame);
      out.push(point.x, point.y);
    }
    pieces.push(out);
  };
  emit(0);
  if (Math.max(...lons) > 180) emit(-360);
  if (Math.min(...lons) < -180) emit(360);
  return pieces;
}

/**
 * Os pedaços de um anel prontos para virar traço, seja no globo ou no mapa plano.
 * O passo maior que um pula pontos: enquanto o globo está girando, metade da malha já
 * desenha o mesmo contorno aos olhos e o quadro sai na metade do tempo.
 */
export function shapeRing(ring: number[], frame: MapFrame, stride = 1): number[][] {
  return frame.kind === 'flat' ? unwrapRing(ring, frame, stride) : projectRing(ring, frame, stride);
}

/** Longitude e latitude de volta, a partir de um ponto da tela sobre a esfera. */
export function unprojectGlobe(x: number, y: number, frame: GlobeFrame): [number, number] | undefined {
  const dx = (x - frame.cx) / frame.r;
  const dy = (frame.cy - y) / frame.r;
  const away = dx * dx + dy * dy;
  if (away > 1) return undefined;
  const dz = Math.sqrt(1 - away);
  const t = frame.tilt * RAD;
  const cost = Math.cos(t);
  const sint = Math.sin(t);
  /* Desfaz a inclinação e devolve o ângulo. */
  const y2 = dy * cost + dz * sint;
  const z2 = dz * cost - dy * sint;
  return [frame.spin + Math.atan2(dx, z2) / RAD, Math.asin(Math.max(-1, Math.min(1, y2))) / RAD];
}
