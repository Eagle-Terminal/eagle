import type { Marker } from './engine/index.ts';
import type { Bar } from './demoBars.ts';
import { timeframeStart } from './demoBars.ts';
import type { Timeframe } from './timeframes.ts';
import type { AdvancedAppearance } from './chartAppearance.ts';
import { EVENT_KINDS } from './chartAppearance.ts';

export type EventKind = typeof EVENT_KINDS[number];
/** Empresa do ativo no gráfico; o que não existir fica de fora da marca d'água. */
export type ChartCompany = { name?: string; description?: string; sector?: string; industry?: string; type?: string };
/** Evento datado do ativo. `time` é o segundo do dia do evento, no relógio da bolsa. */
export type ChartEvent = { time: number; kind: EventKind };

const EVENT_LETTERS: Partial<Record<EventKind, string>> = { Earnings: 'E', Dividends: 'D' };
const EVENT_COLORS: Partial<Record<EventKind, string>> = { Earnings: '#86edaa', Dividends: '#5ac68f' };
export const EVENT_KEYS: Record<EventKind, string> = {
  Earnings: 'eventEarnings', Dividends: 'eventDividends', Splits: 'eventSplits',
  Catalysts: 'eventCatalysts', 'EPS Due': 'eventEpsDue',
};

export const shownEventKinds = (advanced?: AdvancedAppearance): EventKind[] =>
  EVENT_KINDS.filter(kind => advanced?.[EVENT_KEYS[kind]] === true);

/**
 * Marcadores no pé do painel, como no Lab: um E de resultado e um D de dividendo na barra do dia.
 * Os outros tipos entram na lista de eventos mas não desenham — nem no Lab desenham.
 */
export function eventMarkers(bars: Bar[], timeframe: Timeframe, events: ChartEvent[] | undefined, kinds: readonly EventKind[]): Marker[] {
  if (!events?.length || !bars.length || !kinds.length) return [];
  const indexByStart = new Map<number, number>();
  bars.forEach((bar, index) => indexByStart.set(timeframeStart(bar.time, timeframe), index));
  const out: Marker[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    const text = EVENT_LETTERS[event.kind];
    if (!text || !kinds.includes(event.kind)) continue;
    const index = indexByStart.get(timeframeStart(event.time, timeframe));
    if (index === undefined || seen.has(index + text)) continue;
    seen.add(index + text);
    const color = EVENT_COLORS[event.kind] ?? '#86edaa';
    out.push({ index, position: 'bottom', shape: 'none', color, text, textColor: color });
  }
  return out;
}

/** Linhas da marca d'água: título grande com símbolo e timeframe, depois empresa e campos livres. */
export function watermarkLines(advanced: AdvancedAppearance, symbol: string, timeframe: Timeframe, company?: ChartCompany) {
  const size = Number(advanced.watermarkSize ?? 26);
  const small = Math.round(size * 0.45);
  const field = (choice: unknown) => choice === 'Sector' ? company?.sector : choice === 'Industry' ? company?.industry
    : choice === 'Type' ? company?.type : undefined;
  const head = [advanced.watermarkSymbol !== false ? (symbol === 'DEMO' ? 'Simulated data' : symbol) : '',
    advanced.watermarkTimeframe ? timeframe : ''].filter(Boolean).join(' · ');
  const lines: { text: string; weight: number; size: number; leading?: number }[] = head ? [{ text: head, weight: 600, size }] : [];
  const extras = [
    advanced.watermarkCompanyName ? company?.name : undefined,
    advanced.watermarkDescription ? company?.description : undefined,
    field(advanced.watermarkField1), field(advanced.watermarkField2),
  ];
  for (const text of extras) if (text) lines.push({ text, weight: 600, size: small, leading: 1.4 });
  return lines;
}
