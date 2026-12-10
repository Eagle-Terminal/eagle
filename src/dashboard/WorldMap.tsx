import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  WORLD_BAND, WORLD_MARKETS, WORLD_RANGES, defaultWorldMap, marketCountryOf, worldSpread, worldTone,
} from './worldMarkets.ts';
import type { CountryQuote, WorldMapSettings, WorldRange } from './worldMarkets.ts';
import { previewWorldQuotes } from './worldMarketsPreview.ts';
import { WORLD_SHAPES } from './worldShapes.ts';
import { flatFrame, globeFrame, project, shapeRing } from './worldProjection.ts';
import type { MapFrame } from './worldProjection.ts';

const TAU = Math.PI * 2;
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;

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
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

type Rgb = [number, number, number];
type Palette = {
  ocean: Rgb; oceanEdge: Rgb; land: Rgb; quiet: Rgb; border: Rgb; grid: Rgb; glow: Rgb;
  up: Rgb; down: Rgb; gold: Rgb;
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
    ocean: pick('--map-ocean', [17, 48, 69]),
    oceanEdge: pick('--map-ocean-edge', [5, 16, 25]),
    land: pick('--map-land', [91, 96, 102]),
    quiet: pick('--map-quiet', [52, 56, 61]),
    border: pick('--map-border', [12, 14, 16]),
    grid: pick('--map-grid', [90, 120, 140]),
    glow: pick('--map-glow', [78, 168, 224]),
    up: pick('--market-positive', [134, 237, 170]),
    down: pick('--market-negative', [255, 152, 156]),
    gold: pick('--gold', [224, 182, 105]),
  };
}

const css = (color: Rgb, alpha = 1) =>
  `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
const blend = (from: Rgb, to: Rgb, part: number): Rgb =>
  [0, 1, 2].map(at => from[at] + (to[at] - from[at]) * part) as Rgb;

/** Do cinza da terra firme até o verde ou o vermelho cheio, conforme o tamanho do dia. */
const tint = (palette: Palette, tone: number) =>
  blend(palette.land, tone > 0 ? palette.up : palette.down, Math.abs(tone));

type Hit = { id: number; path: Path2D };
type Dot = { id: number; x: number; y: number };

/** O que o mapa desenhou e onde, para o ponteiro saber em que país está. */
type Paint = { hits: Hit[]; dots: Dot[] };

function paint(
  canvas: HTMLCanvasElement, frame: MapFrame, quotes: Map<number, CountryQuote>,
  range: WorldRange, palette: Palette, hover?: number,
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
    /* A atmosfera: um anel de luz que morre para fora, como se o ar pegasse o sol. */
    const halo = context.createRadialGradient(frame.cx, frame.cy, frame.r * 0.96, frame.cx, frame.cy, frame.r * 1.1);
    halo.addColorStop(0, css(palette.glow, 0.72));
    halo.addColorStop(0.3, css(palette.glow, 0.3));
    halo.addColorStop(1, css(palette.glow, 0));
    context.fillStyle = halo;
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r * 1.1, 0, TAU);
    context.fill();

    const sea = context.createRadialGradient(
      frame.cx - frame.r * 0.3, frame.cy - frame.r * 0.3, frame.r * 0.08, frame.cx, frame.cy, frame.r);
    sea.addColorStop(0, css(palette.ocean));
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
  context.strokeStyle = css(palette.grid, 0.14);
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
  let lit: Path2D | undefined;
  for (const shape of WORLD_SHAPES) {
    const path = new Path2D();
    let drawn = false;
    for (const ring of shape.rings) {
      for (const points of shapeRing(ring, frame)) {
        if (points.length < 6) continue;
        path.moveTo(points[0], points[1]);
        for (let at = 2; at < points.length; at += 2) path.lineTo(points[at], points[at + 1]);
        path.closePath();
        drawn = true;
      }
    }
    if (!drawn) continue;
    const quote = quotes.get(shape.id);
    context.fillStyle = quote ? css(tint(palette, worldTone(quote.change, range))) : css(palette.quiet);
    context.fill(path);
    context.strokeStyle = css(palette.border, 0.9);
    context.lineWidth = 0.6;
    context.stroke(path);
    if (quote) hits.push({ id: shape.id, path });
    if (shape.id === hover) lit = path;
  }

  /* Hong Kong e Singapura não cabem nesta escala: entram como ponto. */
  const dots: Dot[] = [];
  for (const country of WORLD_MARKETS) {
    if (!country.at) continue;
    const point = project(country.at[0], country.at[1], frame);
    if (!point.front) continue;
    const quote = quotes.get(country.id);
    const size = country.id === hover ? 4.5 : 3.2;
    context.beginPath();
    context.arc(point.x, point.y, size, 0, TAU);
    context.fillStyle = quote ? css(tint(palette, worldTone(quote.change, range))) : css(palette.quiet);
    context.fill();
    context.strokeStyle = country.id === hover ? css(palette.gold) : css(palette.border, 0.9);
    context.lineWidth = country.id === hover ? 1.2 : 0.7;
    context.stroke();
    dots.push({ id: country.id, x: point.x, y: point.y });
  }

  if (lit) {
    context.strokeStyle = css(palette.gold);
    context.lineWidth = 1.4;
    context.stroke(lit);
  }
  context.restore();

  if (frame.kind === 'globe') {
    context.beginPath();
    context.arc(frame.cx, frame.cy, frame.r, 0, TAU);
    context.strokeStyle = css(palette.glow, 0.45);
    context.lineWidth = 1;
    context.stroke();
  }
  return { hits, dots };
}

/**
 * O mapa-múndi das bolsas: país verde sobe, país vermelho cai, e o ponteiro em cima
 * abre a lista de índices da praça. O globo gira no arrasto; o mapa plano é o mesmo
 * desenho esticado, para quem quer ver o mundo todo de uma vez.
 */
export function WorldMapBoard({ settings = defaultWorldMap, quotes }: {
  settings?: WorldMapSettings;
  /** Sem fonte real ainda: a caixa cai na sessão de demonstração. */
  quotes?: CountryQuote[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painted = useRef<Paint>({ hits: [], dots: [] });
  const turning = useRef<{ x: number; y: number; spin: number; tilt: number; moved: boolean } | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [spin, setSpin] = useState(-40);
  const [tilt, setTilt] = useState(16);
  const [hover, setHover] = useState<{ id: number; x: number; y: number }>();

  const reading = useMemo(() => quotes ?? previewWorldQuotes(settings.range), [quotes, settings.range]);
  const byId = useMemo(() => new Map(reading.map(quote => [quote.id, quote])), [reading]);
  const spread = useMemo(() => worldSpread(reading), [reading]);

  useEffect(() => {
    /* Mede a tela do desenho, não a caixa inteira: o rodapé não entra na conta do globo. */
    const element = canvas.current;
    if (!element) return;
    const watch = new ResizeObserver(([entry]) => {
      const rect = entry.contentRect;
      setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const frame = useMemo(() => settings.view === 'globe'
    ? globeFrame(size.width, size.height, spin, tilt)
    : flatFrame(size.width, size.height), [settings.view, size, spin, tilt]);

  const redraw = useCallback(() => {
    const element = canvas.current;
    if (!element || size.width < 8 || size.height < 8) return;
    painted.current = paint(element, frame, byId, settings.range, readPalette(element), hover?.id);
  }, [frame, byId, settings.range, size, hover?.id]);

  useEffect(redraw, [redraw]);

  const look = (event: { clientX: number; clientY: number }) => {
    const element = canvas.current;
    if (!element) return undefined;
    const rect = element.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const context = element.getContext('2d');
    const { hits, dots } = painted.current;
    for (const dot of dots) {
      if ((dot.x - x) ** 2 + (dot.y - y) ** 2 < 36) return { id: dot.id, x, y };
    }
    if (context) {
      for (let at = hits.length - 1; at >= 0; at -= 1) {
        if (context.isPointInPath(hits[at].path, x * (window.devicePixelRatio || 1),
          y * (window.devicePixelRatio || 1))) return { id: hits[at].id, x, y };
      }
    }
    return undefined;
  };

  const country = hover ? marketCountryOf(hover.id) : undefined;
  const quote = hover ? byId.get(hover.id) : undefined;
  const band = WORLD_BAND[settings.range];

  return <div className="world-map" ref={box}>
    <canvas ref={canvas} className="world-map-canvas" width={size.width} height={size.height}
      data-turn={settings.view === 'globe' || undefined} tabIndex={0} role="img"
      aria-label={`World markets, ${settings.range}: ${spread.up} up, ${spread.down} down`}
      onPointerDown={event => {
        if (settings.view !== 'globe') return;
        event.currentTarget.setPointerCapture(event.pointerId);
        turning.current = { x: event.clientX, y: event.clientY, spin, tilt, moved: false };
      }}
      onPointerMove={event => {
        const turn = turning.current;
        if (turn) {
          const dx = event.clientX - turn.x;
          const dy = event.clientY - turn.y;
          if (Math.abs(dx) + Math.abs(dy) > 2) turn.moved = true;
          setSpin(turn.spin + dx * 0.4);
          setTilt(Math.max(-80, Math.min(80, turn.tilt + dy * 0.3)));
          if (turn.moved && hover) setHover(undefined);
          return;
        }
        setHover(look(event));
      }}
      onPointerUp={event => {
        if (turning.current) event.currentTarget.releasePointerCapture(event.pointerId);
        turning.current = undefined;
      }}
      onPointerLeave={() => {
        turning.current = undefined;
        setHover(undefined);
      }}
      onBlur={() => setHover(undefined)}
      onKeyDown={event => {
        if (settings.view !== 'globe') return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          setSpin(current => current + (event.key === 'ArrowLeft' ? -8 : 8));
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          setTilt(current => Math.max(-80, Math.min(80, current + (event.key === 'ArrowUp' ? 6 : -6))));
        }
      }} />
    {country && quote && <div className="world-map-tip" role="tooltip"
      data-side={hover && hover.x > size.width / 2 ? 'left' : 'right'}
      style={{ left: `${hover?.x ?? 0}px`, top: `${hover?.y ?? 0}px` }}>
      <strong>{country.name}<em data-tone={quote.change > 0 ? 'up' : quote.change < 0 ? 'down' : undefined}>
        {signed(quote.change)}</em></strong>
      <dl>
        {quote.indexes.map(item => <div key={item.symbol}>
          <dt>{item.name}</dt>
          <dd data-tone={item.change > 0 ? 'up' : item.change < 0 ? 'down' : undefined}>{signed(item.change)}</dd>
        </div>)}
      </dl>
    </div>}
    <div className="world-map-foot">
      <span className="world-map-spread">
        <b data-tone="up">{spread.up}</b> up · <b data-tone="down">{spread.down}</b> down
      </span>
      <span className="world-map-scale" aria-hidden="true">
        <i>−{band}%</i>
        <u />
        <i>+{band}%</i>
      </span>
    </div>
  </div>;
}
