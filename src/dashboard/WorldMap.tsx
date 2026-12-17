import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  WORLD_BAND, WORLD_MARKETS, WORLD_RANGES, countryQuotes, defaultWorldMap, marketCountryOf, validWorldFeed, worldSpread, worldTone,
} from './worldMarkets.ts';
import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import type { CountryQuote, WorldMapSettings, WorldRange } from './worldMarkets.ts';
import { WORLD_SHAPES } from './worldShapes.ts';
import { flatFrame, globeFrame, project, shapeRing } from './worldProjection.ts';
import { WatchlistDivider } from './WatchlistDivider.tsx';
import type { MapFrame } from './worldProjection.ts';

const TAU = Math.PI * 2;
/** Abaixo disto o país não se vê: vira um ponto, que dá para enxergar e para apontar. */
const TINY = 7;
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;
const toneName = (change: number) => change > 0 ? 'up' : change < 0 ? 'down' : undefined;
/** Quanto do mapa sobrou para fora da caixa, de cada lado: é até aí que o arrasto vai. */
const slack = (span: number, box: number) => Math.max(0, (span - box) / 2);

/** A vista e a janela: é o que a pessoa troca, então fica no topo da caixa. */
export function WorldMapControls({ settings = defaultWorldMap, onSettings }: {
  settings?: WorldMapSettings;
  onSettings: (settings: WorldMapSettings) => void;
}) {
  return <div className="news-controls">
    <div className="news-feeds" role="group" aria-label="View">
      {(['globe', 'flat'] as const).map(view => <button key={view} type="button"
        data-on={settings.view === view || undefined} aria-pressed={settings.view === view}
        onClick={() => onSettings({ ...settings, view })}>{view === 'globe' ? 'Globe' : 'Map'}</button>)}
    </div>
    <div className="news-feeds" role="group" aria-label="Range">
      {WORLD_RANGES.map(range => <button key={range} type="button"
        data-on={settings.range === range || undefined} aria-pressed={settings.range === range}
        onClick={() => onSettings({ ...settings, range })}>{range}</button>)}
    </div>
  </div>;
}

type Rgb = [number, number, number];
type Palette = {
  ocean: Rgb; oceanEdge: Rgb; land: Rgb; quiet: Rgb; border: Rgb; grid: Rgb; glow: Rgb;
  up: Rgb; upDim: Rgb; down: Rgb; downDim: Rgb; gold: Rgb; star: Rgb;
};

function parse(value: string, fallback: Rgb): Rgb {
  const text = value.trim();
  if (text.startsWith('#')) {
    const hex = text.length === 4
      ? text.slice(1).split('').map(part => part + part).join('')
      : text.slice(1, 7);
    if (hex.length !== 6) return fallback;
    return [0, 2, 4].map(at => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb;
  }
  const numbers = text.match(/-?\d+(\.\d+)?/g);
  return numbers && numbers.length >= 3 ? [Number(numbers[0]), Number(numbers[1]), Number(numbers[2])] : fallback;
}

/** A paleta mora no CSS, para o mapa virar junto com o tema. */
function readPalette(element: HTMLElement): Palette {
  const style = getComputedStyle(element);
  const pick = (name: string, fallback: Rgb) => parse(style.getPropertyValue(name), fallback);
  return {
    ocean: pick('--map-ocean', [14, 43, 62]),
    oceanEdge: pick('--map-ocean-edge', [4, 13, 21]),
    land: pick('--map-land', [91, 96, 102]),
    quiet: pick('--map-quiet', [52, 56, 61]),
    border: pick('--map-border', [11, 13, 15]),
    grid: pick('--map-grid', [95, 144, 180]),
    glow: pick('--map-glow', [78, 168, 224]),
    up: pick('--map-up', [58, 214, 126]),
    upDim: pick('--map-up-dim', [15, 63, 40]),
    down: pick('--map-down', [242, 96, 109]),
    downDim: pick('--map-down-dim', [75, 22, 29]),
    gold: pick('--gold', [224, 182, 105]),
    star: pick('--map-star', [196, 214, 230]),
  };
}

const css = (color: Rgb, alpha = 1) =>
  `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
const blend = (from: Rgb, to: Rgb, part: number): Rgb =>
  [0, 1, 2].map(at => from[at] + (to[at] - from[at]) * part) as Rgb;

/**
 * A cor do país. Não é o cinza clareando para verde — isso dá um pastel lavado numa
 * área grande —, é a cor funda do lado acendendo até o tom cheio: alta pequena é verde
 * escuro, alta grande é verde aceso. O cinza fica para quem de fato não andou.
 */
function tint(palette: Palette, tone: number): Rgb {
  const strength = Math.abs(tone);
  if (!strength) return palette.land;
  const base = blend(palette.land, tone > 0 ? palette.upDim : palette.downDim, Math.min(1, strength * 4));
  return blend(base, tone > 0 ? palette.up : palette.down, strength);
}

type Hit = { id: number; path: Path2D };
type Dot = { id: number; x: number; y: number; color: string };
/** O que o mapa desenhou e onde, para o ponteiro saber em que país está. */
type Paint = { hits: Hit[]; dots: Dot[] };

type Star = { x: number; y: number; r: number; a: number };

/** O céu atrás do globo. Semeado, para não piscar a cada quadro. */
function starField(width: number, height: number): Star[] {
  let seed = 20261210;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const count = Math.round(width * height / 2600);
  return Array.from({ length: count }, () => ({
    x: next() * width,
    y: next() * height,
    r: 0.3 + next() * 0.85,
    a: 0.18 + next() * 0.6,
  }));
}

function paint(
  canvas: HTMLCanvasElement, frame: MapFrame, quotes: Map<number, CountryQuote>,
  range: WorldRange, palette: Palette, stars: Star[], stride: number, hover?: number,
): Paint {
  const context = canvas.getContext('2d');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!context) return { hits: [], dots: [] };
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  if (frame.kind === 'globe') {
    for (const star of stars) {
      context.globalAlpha = star.a;
      context.fillStyle = css(palette.star);
      context.beginPath();
      context.arc(star.x, star.y, star.r, 0, TAU);
      context.fill();
    }
    context.globalAlpha = 1;

    /* A atmosfera: o ar pega a luz na borda e some depressa para fora. */
    const halo = context.createRadialGradient(frame.cx, frame.cy, frame.r * 0.99, frame.cx, frame.cy, frame.r * 1.14);
    halo.addColorStop(0, css(palette.glow, 0.85));
    halo.addColorStop(0.18, css(palette.glow, 0.34));
    halo.addColorStop(0.55, css(palette.glow, 0.09));
    halo.addColorStop(1, css(palette.glow, 0));
    context.fillStyle = halo;
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r * 1.14, 0, TAU);
    context.fill();

    const sea = context.createRadialGradient(
      frame.cx - frame.r * 0.35, frame.cy - frame.r * 0.35, frame.r * 0.05, frame.cx, frame.cy, frame.r);
    sea.addColorStop(0, css(palette.ocean));
    sea.addColorStop(0.75, css(blend(palette.ocean, palette.oceanEdge, 0.7)));
    sea.addColorStop(1, css(palette.oceanEdge));
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r, 0, TAU);
    context.fillStyle = sea;
    context.fill();
    context.save();
    context.clip();
  } else {
    context.fillStyle = css(palette.oceanEdge);
    context.fillRect(frame.x, frame.y, frame.w, frame.h);
    context.save();
    context.beginPath();
    context.rect(frame.x, frame.y, frame.w, frame.h);
    context.clip();
  }

  /* Os paralelos e meridianos de trinta em trinta graus, só para dar profundidade. */
  context.strokeStyle = css(palette.grid, 0.13);
  context.lineWidth = 0.5;
  const line = (points: [number, number][]) => {
    context.beginPath();
    let pen = false;
    for (const [lon, lat] of points) {
      const point = project(lon, lat, frame);
      if (!point.front) {
        pen = false;
        continue;
      }
      if (pen) context.lineTo(point.x, point.y);
      else {
        context.moveTo(point.x, point.y);
        pen = true;
      }
    }
    context.stroke();
  };
  for (let lon = -180; lon <= 180; lon += 30) {
    line(Array.from({ length: 37 }, (_, step) => [lon, -90 + step * 5] as [number, number]));
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    line(Array.from({ length: 73 }, (_, step) => [-180 + step * 5, lat] as [number, number]));
  }

  const hits: Hit[] = [];
  const dots: Dot[] = [];
  let lit: Path2D | undefined;
  for (const shape of WORLD_SHAPES) {
    const path = new Path2D();
    let drawn = false;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const ring of shape.rings) {
      for (const points of shapeRing(ring, frame, stride)) {
        if (points.length < 6) continue;
        path.moveTo(points[0], points[1]);
        for (let at = 2; at < points.length; at += 2) path.lineTo(points[at], points[at + 1]);
        path.closePath();
        drawn = true;
        for (let at = 0; at < points.length; at += 2) {
          if (points[at] < left) left = points[at];
          if (points[at] > right) right = points[at];
          if (points[at + 1] < top) top = points[at + 1];
          if (points[at + 1] > bottom) bottom = points[at + 1];
        }
      }
    }
    if (!drawn) continue;
    const quote = quotes.get(shape.id);
    const color = quote ? css(tint(palette, worldTone(quote.change, range))) : css(palette.quiet);
    context.fillStyle = color;
    context.fill(path);
    context.strokeStyle = css(palette.border, 0.85);
    context.lineWidth = 0.5;
    context.stroke(path);
    if (!quote) continue;
    /* Hong Kong, Singapura, Bahrein: nesta escala são menos de um pixel. Ganham ponto. */
    if (Math.max(right - left, bottom - top) < TINY) {
      dots.push({ id: shape.id, x: (left + right) / 2, y: (top + bottom) / 2, color });
    } else {
      hits.push({ id: shape.id, path });
      if (shape.id === hover) lit = path;
    }
  }

  for (const dot of dots) {
    const size = dot.id === hover ? 4.6 : 3.4;
    context.beginPath();
    context.arc(dot.x, dot.y, size, 0, TAU);
    context.fillStyle = dot.color;
    context.fill();
    context.strokeStyle = dot.id === hover ? css(palette.gold) : css(palette.border, 0.95);
    context.lineWidth = dot.id === hover ? 1.4 : 0.8;
    context.stroke();
  }

  if (lit) {
    context.strokeStyle = css(palette.gold);
    context.lineWidth = 1.5;
    context.stroke(lit);
  }

  if (frame.kind === 'globe') {
    /* A sombra da curvatura: a borda escurece, senão o disco não parece bola. */
    const edge = context.createRadialGradient(frame.cx, frame.cy, frame.r * 0.82, frame.cx, frame.cy, frame.r);
    edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    context.fillStyle = edge;
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r, 0, TAU);
    context.fill();
  }
  context.restore();

  if (frame.kind === 'globe') {
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r, 0, TAU);
    context.strokeStyle = css(palette.glow, 0.5);
    context.lineWidth = 1;
    context.stroke();
  }
  return { hits, dots };
}

/** Onde o país está no globo, para a lista poder girar a bola até ele. */
function centreOf(id: number): [number, number] | undefined {
  const shape = WORLD_SHAPES.find(item => item.id === id);
  if (!shape) return undefined;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const ring of shape.rings) {
    for (let at = 0; at < ring.length; at += 2) {
      if (ring[at] < left) left = ring[at];
      if (ring[at] > right) right = ring[at];
      if (ring[at + 1] < top) top = ring[at + 1];
      if (ring[at + 1] > bottom) bottom = ring[at + 1];
    }
  }
  /* País que cruza a linha de data tem caixa do mundo inteiro: fica com o meio de lá. */
  const lon = right - left > 180 ? 180 : (left + right) / 2;
  return [lon, (top + bottom) / 2];
}

/**
 * O mapa-múndi das bolsas: país verde sobe, país vermelho cai, e o ponteiro em cima
 * abre a lista de índices da praça. O globo gira no arrasto e segue girando um pouco
 * depois de soltar; o mapa plano é o mesmo desenho esticado, com zoom na roda.
 */
const emptyQuotes: CountryQuote[] = [];

export function WorldMapBoard({ settings = defaultWorldMap, onSettings, quotes }: {
  settings?: WorldMapSettings;
  onSettings?: (settings: WorldMapSettings) => void;
  quotes?: CountryQuote[];
}) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painted = useRef<Paint>({ hits: [], dots: [] });
  const turning = useRef<{
    x: number; y: number; spin: number; tilt: number; px: number; py: number; vx: number; vy: number;
  } | undefined>(undefined);
  const gliding = useRef(0);
  const waiting = useRef(0);
  /*
   * Onde a câmera está fica em ref, não em estado. Girar o globo redesenha o canvas a
   * cada quadro, e se cada quadro também fosse um render do React a lista do lado seria
   * reconstruída sessenta vezes por segundo — a bola engasga por causa de texto que não
   * mudou. O React só entra quando muda algo que está no HTML: a caixinha e o destaque.
   */
  const view = useRef({ spin: -40, tilt: 16, zoom: 1, px: 0, py: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  /* A largura da caixa inteira decide se cabe a coluna do lado. Fosse a da tela do
     desenho, abrir a coluna estreitaria a tela, que fecharia a coluna, que alargaria
     a tela: a caixa ficaria piscando sozinha. */
  const [room, setRoom] = useState(0);
  const [hover, setHover] = useState<{ id: number; x: number; y: number }>();
  const [pinned, setPinned] = useState<number>();

  const feed = usePanelFeed(historyPilot && !quotes ? '/api/market-reference?feed=world' : undefined, validWorldFeed);
  const reading = useMemo(() => quotes ?? (feed.data ? countryQuotes(feed.data, settings.range) : emptyQuotes),
    [feed.data, settings.range, quotes]);
  const byId = useMemo(() => new Map(reading.map(quote => [quote.id, quote])), [reading]);
  const spread = useMemo(() => worldSpread(reading), [reading]);
  const ranked = useMemo(() => [...reading].sort((a, b) => b.change - a.change), [reading]);
  const stars = useMemo(() => starField(size.width, size.height), [size]);

  useLayoutEffect(() => {
    /* Mede a tela do desenho, não a caixa inteira: o rodapé não entra na conta do globo.
       A primeira medida é tirada na hora, senão a caixa abre em branco por um quadro. */
    const element = canvas.current;
    if (!element) return;
    const read = () => {
      setSize(current => {
        const width = Math.round(element.clientWidth);
        const height = Math.round(element.clientHeight);
        return current.width === width && current.height === height ? current : { width, height };
      });
      /* Redesenha na hora, sem esperar o React: o tamanho novo já está no elemento. */
      paintNow.current();
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const read = () => setRoom(Math.round(element.clientWidth));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const frameOf = useCallback((): MapFrame => {
    const camera = view.current;
    /* A medida sai do próprio canvas, não do estado: quando a coluna do lado abre ou
       fecha, o desenho tem de sair já no tamanho novo, no mesmo quadro — pelo estado
       ele chegaria um quadro atrasado e a bola apareceria esticada por um instante. */
    const element = canvas.current;
    const width = element?.clientWidth || size.width;
    const height = element?.clientHeight || size.height;
    if (settings.view === 'globe') return globeFrame(width, height, camera.spin, camera.tilt);
    const base = flatFrame(width, height);
    /* O arrasto guardado tem de caber na caixa de agora. Sem isto, fechar a coluna do
       lado alarga o mapa, a folga diminui, e o deslocamento que era válido passa a
       puxar o mapa para fora: aparece preto na borda. */
    camera.px = Math.max(-slack(base.w * camera.zoom, width), Math.min(slack(base.w * camera.zoom, width), camera.px));
    camera.py = Math.max(-slack(base.h * camera.zoom, height), Math.min(slack(base.h * camera.zoom, height), camera.py));
    return {
      ...base,
      w: base.w * camera.zoom,
      h: base.h * camera.zoom,
      x: base.x - (base.w * (camera.zoom - 1)) / 2 + camera.px,
      y: base.y - (base.h * (camera.zoom - 1)) / 2 + camera.py,
    };
  }, [settings.view, size]);
  const paintNow = useRef<() => void>(() => {});

  const marked = hover?.id ?? pinned;
  const draw = useCallback((stride = 1) => {
    const element = canvas.current;
    if (!element || size.width < 8 || size.height < 8) return;
    painted.current = paint(
      element, frameOf(), byId, settings.range, readPalette(element), stars, stride, marked);
  }, [frameOf, byId, settings.range, size, stars, marked]);

  /* Um desenho por quadro, não um por evento do mouse. */
  const schedule = useCallback((stride = 1) => {
    if (waiting.current) return;
    waiting.current = requestAnimationFrame(() => {
      waiting.current = 0;
      draw(stride);
    });
  }, [draw]);

  /* Antes de o navegador pintar, não depois: assim a caixa nunca mostra o quadro velho
     esticado no tamanho novo. */
  useLayoutEffect(() => {
    paintNow.current = () => draw();
    draw();
  }, [draw]);

  useEffect(() => () => {
    cancelAnimationFrame(gliding.current);
    cancelAnimationFrame(waiting.current);
  }, []);

  /* Soltou o globo girando, ele continua e vai parando, como uma bola de verdade. */
  const glide = (vx: number, vy: number) => {
    cancelAnimationFrame(gliding.current);
    let dx = vx;
    let dy = vy;
    const step = () => {
      dx *= 0.94;
      dy *= 0.94;
      if (Math.abs(dx) < 0.03 && Math.abs(dy) < 0.03) {
        draw();
        return;
      }
      view.current.spin += dx;
      view.current.tilt = Math.max(-80, Math.min(80, view.current.tilt + dy));
      draw(2);
      gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };

  const look = (event: { clientX: number; clientY: number }) => {
    const element = canvas.current;
    if (!element) return undefined;
    const rect = element.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const context = element.getContext('2d');
    const { hits, dots } = painted.current;
    for (const dot of dots) {
      if ((dot.x - x) ** 2 + (dot.y - y) ** 2 < 42) return { id: dot.id, x, y };
    }
    if (context) {
      const ratio = window.devicePixelRatio || 1;
      for (let at = hits.length - 1; at >= 0; at -= 1) {
        if (context.isPointInPath(hits[at].path, x * ratio, y * ratio)) return { id: hits[at].id, x, y };
      }
    }
    return undefined;
  };

  /* Gira a bola até o país, que é o que a lista do lado faz quando se clica nela. */
  const turnTo = (id: number) => {
    const centre = centreOf(id);
    if (!centre || settings.view !== 'globe') return;
    cancelAnimationFrame(gliding.current);
    const from = view.current.spin;
    /* Vai pelo caminho curto, não dá a volta ao mundo. */
    const delta = ((centre[0] - from + 540) % 360) - 180;
    const fromTilt = view.current.tilt;
    const toTilt = Math.max(-55, Math.min(55, centre[1]));
    const start = performance.now();
    const step = (now: number) => {
      const part = Math.min(1, (now - start) / 420);
      const ease = 1 - (1 - part) ** 3;
      view.current.spin = from + delta * ease;
      view.current.tilt = fromTilt + (toTilt - fromTilt) * ease;
      draw(part < 1 ? 2 : 1);
      if (part < 1) gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };

  const country = marked ? marketCountryOf(marked) : undefined;
  const quote = marked ? byId.get(marked) : undefined;
  const band = WORLD_BAND[settings.range];
  /* A coluna do lado só cabe quando sobra largura: em caixa estreita ela comeria o mapa. */
  const fits = room > 560;
  const open = fits && settings.aside !== false;
  const movers = [ranked.slice(0, 5), ranked.slice(-5).reverse()];

  return <div className="world-map" ref={box} data-room={fits || undefined} data-aside={open || undefined}>
    <div className="world-map-plot">
      <canvas ref={canvas} className="world-map-canvas" tabIndex={0} role="img"
        aria-label={!reading.length ? 'World markets, quotes unavailable' : `World markets, ${settings.range}: ${spread.up} up, ${spread.down} down`}
        onPointerDown={event => {
          cancelAnimationFrame(gliding.current);
          event.currentTarget.setPointerCapture(event.pointerId);
          const camera = view.current;
          turning.current = {
            x: event.clientX, y: event.clientY,
            spin: camera.spin, tilt: camera.tilt, px: camera.px, py: camera.py, vx: 0, vy: 0,
          };
        }}
        onPointerMove={event => {
          const turn = turning.current;
          if (!turn) {
            setHover(look(event));
            return;
          }
          const dx = event.clientX - turn.x;
          const dy = event.clientY - turn.y;
          const camera = view.current;
          if (settings.view === 'globe') {
            /* O globo vai para onde a mão vai: arrastar para a direita traz o que está
               à esquerda, e para isso a longitude do meio tem de diminuir. */
            const spin = turn.spin - dx * 0.4;
            const tilt = Math.max(-80, Math.min(80, turn.tilt + dy * 0.3));
            /* A velocidade do último empurrão é o que vai virar inércia ao soltar. */
            turn.vx = spin - camera.spin;
            turn.vy = tilt - camera.tilt;
            camera.spin = spin;
            camera.tilt = tilt;
          } else {
            const base = flatFrame(size.width, size.height);
            /* Arrastar alcança o que ficou cortado, e para no fim do mapa. */
            camera.px = Math.max(-slack(base.w * camera.zoom, size.width),
              Math.min(slack(base.w * camera.zoom, size.width), turn.px + dx));
            camera.py = Math.max(-slack(base.h * camera.zoom, size.height),
              Math.min(slack(base.h * camera.zoom, size.height), turn.py + dy));
          }
          if (Math.abs(dx) + Math.abs(dy) > 2 && hover) setHover(undefined);
          schedule(2);
        }}
        onPointerUp={event => {
          const turn = turning.current;
          event.currentTarget.releasePointerCapture(event.pointerId);
          turning.current = undefined;
          if (turn && settings.view === 'globe') glide(turn.vx, turn.vy);
          else draw();
        }}
        onPointerLeave={() => {
          turning.current = undefined;
          setHover(undefined);
        }}
        onWheel={event => {
          if (settings.view !== 'flat') return;
          const camera = view.current;
          const next = Math.max(1, Math.min(6, camera.zoom * (event.deltaY < 0 ? 1.18 : 1 / 1.18)));
          if (next === camera.zoom) return;
          if (next === 1) {
            camera.zoom = 1;
            camera.px = 0;
            camera.py = 0;
            schedule();
            return;
          }
          /* O lugar embaixo do ponteiro é o que fica parado: a roda aproxima dali. */
          const rect = event.currentTarget.getBoundingClientRect();
          const base = flatFrame(size.width, size.height);
          const current = frameOf();
          if (current.kind !== 'flat') return;
          const at = event.clientX - rect.left;
          const down = event.clientY - rect.top;
          const partX = (at - current.x) / current.w;
          const partY = (down - current.y) / current.h;
          const slackX = slack(base.w * next, size.width);
          const slackY = slack(base.h * next, size.height);
          camera.px = Math.max(-slackX, Math.min(slackX,
            at - partX * base.w * next - base.x + base.w * (next - 1) / 2));
          camera.py = Math.max(-slackY, Math.min(slackY,
            down - partY * base.h * next - base.y + base.h * (next - 1) / 2));
          camera.zoom = next;
          schedule();
        }}
        onBlur={() => setHover(undefined)}
        onKeyDown={event => {
          if (settings.view !== 'globe') return;
          const camera = view.current;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            camera.spin += event.key === 'ArrowLeft' ? -8 : 8;
            schedule();
          }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            camera.tilt = Math.max(-80, Math.min(80, camera.tilt + (event.key === 'ArrowUp' ? 6 : -6)));
            schedule();
          }
        }} />
      {country && quote && hover && <div className="world-map-tip" role="tooltip"
        data-side={hover.x > size.width / 2 ? 'left' : 'right'}
        style={{ left: `${hover.x}px`, top: `${hover.y}px` }}>
        <strong>{country.name}<em data-tone={toneName(quote.change)}>{signed(quote.change)}</em></strong>
        <dl>
          {quote.indexes.map(item => <div key={item.symbol}>
            <dt>{item.name}{item.time && <small> · {new Date(item.time * 1000).toISOString().slice(5, 10)}</small>}</dt>
            <dd data-tone={toneName(item.change)}>{signed(item.change)}</dd>
          </div>)}
        </dl>
      </div>}
    </div>
    {fits && <WatchlistDivider sidebarId={listId} collapsed={!open}
      label="Map and movers divider" name="movers list"
      onToggle={() => {
        setPinned(undefined);
        onSettings?.({ ...settings, aside: settings.aside === false });
      }} onCancelResize={() => {}} />}
    {open && <div className="world-map-side" id={listId}>
      {movers.map((group, at) => <dl key={at} className="world-map-movers">
        <dt>{at ? 'Laggards' : 'Leaders'}</dt>
        {group.map(item => {
          const place = marketCountryOf(item.id);
          return place && <dd key={item.id}>
            <button type="button" data-on={marked === item.id || undefined}
              onPointerEnter={() => setPinned(item.id)} onPointerLeave={() => setPinned(undefined)}
              onClick={() => turnTo(item.id)}>
              <span>{place.name}</span>
              <em data-tone={toneName(item.change)}>{signed(item.change)}</em>
            </button>
          </dd>;
        })}
      </dl>)}
    </div>}
    <div className="world-map-foot">
      <span className="world-map-spread">
        {reading.length ? <><b data-tone="up">{spread.up}</b> up · <b data-tone="down">{spread.down}</b> down
          {!quotes && <span title="TradingView · markets with a reference index · quotes may be delayed"> · {reading.length}/{WORLD_MARKETS.length}</span>}
        </> : feed.status === 'loading' ? 'Loading world markets…' : 'World market quotes unavailable'}
        {feed.status === 'failed' && <button className="market-compact-button" type="button" onClick={feed.retry}>
          {reading.length ? 'Stale · Retry' : 'Retry'}</button>}
      </span>
      <span className="world-map-scale" aria-hidden="true">
        <i>−{band}%</i>
        <u />
        <i>+{band}%</i>
      </span>
    </div>
  </div>;
}
