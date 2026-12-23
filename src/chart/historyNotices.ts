import { eagleFetch } from '../eagleFetch.ts';
// Notices of the history charts (docs/requirements.md, "Gráfico — avisos e registro"): what the panel tells the user
// about its bars, and the notices it records on the history service (POST /api/chart-notice, kept in SQLite).

/** What the panel knows of its history when it picks a notice. */
export type HistoryNoticeState = {
  /** History symbol and timeframe of the panel; undefined when the symbol or the timeframe has no history. */
  symbol?: string;
  timeframe?: string;
  /** Timeframes the symbol has, for a timeframe without history. */
  timeframes?: readonly string[];
  /** Bars on screen. */
  shown: number;
  loading: boolean;
  /** A request the view needs failed. */
  error: boolean;
  /** The series has no bar in its window: the opening ended with none. */
  empty: boolean;
  /** The history starts after the view's first needed bar: its first date. */
  startsOn?: string;
};

/**
 * The panel's notice: with no bars, why (no symbol, no history in the timeframe, no bars, a failure, still loading);
 * with bars, a failure of the older ones, a load, or where a short history starts. `retry` when the user can try again.
 */
export function historyNotice(state: HistoryNoticeState): { text: string; retry: boolean } | undefined {
  if (!state.shown) {
    if (!state.symbol) return { text: 'Choose a symbol with history', retry: false };
    if (!state.timeframe) return { text: `${state.symbol} history is available in ${state.timeframes?.join(', ')}`, retry: false };
    if (state.error) return { text: 'Could not load historical bars', retry: true };
    if (state.empty) return { text: `No ${state.timeframe} bars for ${state.symbol}`, retry: false };
    return { text: 'Loading historical bars…', retry: false };
  }
  if (state.error) return { text: 'Could not load older bars', retry: true };
  if (state.loading) return { text: 'Loading bars…', retry: false };
  if (state.startsOn) return { text: `History starts ${state.startsOn}`, retry: false };
  return undefined;
}

/**
 * A notice recorded on the service: an opening that ended without bars ("empty") or a failed history query
 * ("failure"). `ticker` is the symbol on screen (BF-B), `symbol` the one queried (BF.B), `base` the stored series
 * the timeframe is grouped from, `range` "head" or "before <date>".
 */
export type ChartNotice = {
  kind: 'empty' | 'failure';
  ticker: string;
  symbol: string;
  timeframe: string;
  session: 'regular' | 'extended' | 'continuous';
  base: string;
  range: string;
  reason: string;
};

// Notices sent from this page, by content: the same one again within the window is not sent (the service counts
// repeats across pages and users).
const RESEND_MS = 10 * 60_000;
const sent = new Map<string, number>();
let posted = 0;

/**
 * Records a notice on the service, once per window and page. Cancelled loads are no failure and are left out. Nothing
 * is asked of Alpaca: the service only stores what the chart saw.
 */
export function reportChartNotice(notice: ChartNotice, now = Date.now()) {
  if (notice.kind === 'failure' && notice.reason === 'cancelled') return false;
  const id = JSON.stringify(notice);
  if ((sent.get(id) ?? -Infinity) > now - RESEND_MS) return false;
  sent.set(id, now);
  if (sent.size > 200) sent.delete(sent.keys().next().value!);
  posted++;
  void eagleFetch('/api/chart-notice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: id, keepalive: true }).catch(() => {});
  return true;
}

/** Notices sent from this page, for tests and measurements; `reset` forgets them. */
export function chartNoticeStats({ reset = false } = {}) {
  const stats = { posted, remembered: sent.size };
  if (reset) {
    sent.clear();
    posted = 0;
  }
  return stats;
}
