// Which company a ticker's bars belong to. Alpaca identifies a series by its ticker and maps renames with `asof` (default:
// today), but a reused ticker may still return the bars of the company that held it before, and a ticker without trades
// may return flat placeholder bars. A ticker alone is therefore not an identity once there is evidence of reuse.
//
// Two protections, both on the daily bars and on the intraday bases:
// 1. LISTINGS, decided case by case from public records (docs/warehouse-preload-report.md has each source). `since` is the
//    first session of the current listing: older bars are neither asked for nor served. Bars already stored stay in the
//    file, unread, so removing an entry shows them again.
// 2. identityBreak(), for tickers nobody has reviewed yet. It only stops the history from growing past the break and
//    records a pending review; it never hides or removes a stored bar, and price jumps alone never trigger it.

const day = date => Date.parse(date + 'T00:00:00Z') / 1000;
const HISTORY_FLOOR = 0;

/**
 * kind: `reused` (another issuer or fund held the ticker), `relisted` (older bars are of another share or unit),
 * `continuous` (reviewed: the same company across a suspension or rename), `delisted` (`last`: its final session).
 */
export const LISTINGS = Object.freeze({
  DRAM: { kind: 'reused', since: '2026-04-02', now: 'Roundhill Memory ETF', before: 'Dataram, USAU since 2017-06-26' },
  PS: { kind: 'reused', since: '2026-04-29', now: 'Pershing Square Inc.', before: 'Pluralsight, acquired 2021-04-06' },
  FLY: { kind: 'reused', since: '2025-08-07', now: 'Firefly Aerospace', before: 'Fly Leasing, acquired 2021-08-02' },
  MSGR: { kind: 'reused', since: '2026-10-27', now: 'MSG Rangers Corp.', before: 'Direxion mRNA ETF, last traded 2023-04-21' },
  NP: { kind: 'reused', since: '2025-10-01', now: 'Neptune Insurance', before: 'Neenah, merged 2022-07-06' },
  JAN: { kind: 'reused', since: '2026-03-20', now: 'Janus Living', before: 'JanOne, ALTS since 2024-07-15' },
  LIFE: { kind: 'reused', since: '2026-01-29', now: 'Ethos Technologies', before: 'aTyr Pharma, ATYR since 2024-06-05' },
  VIA: { kind: 'reused', since: '2025-09-12', now: 'Via Transportation', before: 'Via Renewables, private since 2024-06-13' },
  LINE: { kind: 'reused', since: '2024-07-25', now: 'Lineage', before: 'Linn Energy, off Nasdaq since 2016-05-24' },
  NBIS: { kind: 'continuous', now: 'Nebius Group, formerly Yandex N.V. (YNDX)', before: 'halted 2022-02-28 to 2024-10-21' },
  IRDM: { kind: 'delisted', last: '2026-12-16', now: 'Iridium, acquired by Rocket Lab on 2026-12-17' },
  // Found by the same review of the 2,017 stored daily series.
  IBTA: { kind: 'reused', since: '2024-04-18', now: 'Ibotta', before: 'iShares iBonds Dec 2021 Term Treasury ETF' },
  LB: { kind: 'reused', since: '2024-06-28', now: 'LandBridge', before: 'L Brands' },
  VOLT: { kind: 'reused', since: '2024-12-04', now: 'Tema Electrification ETF', before: 'Volt Information Sciences' },
  ZBIO: { kind: 'reused', since: '2024-09-13', now: 'Zenas BioPharma', before: 'not identified' },
  SAIL: { kind: 'relisted', since: '2025-02-13', now: 'SailPoint, Inc.', before: 'SailPoint Technologies Holdings, private in 2022' },
  DOW: { kind: 'relisted', since: '2019-04-02', now: 'Dow Inc.', before: 'The Dow Chemical Company' },
  LTM: { kind: 'relisted', since: '2024-07-25', now: 'LATAM Airlines, 2,000 shares per ADS', before: 'one share per ADS, delisted in 2020' },
  NESR: { kind: 'continuous', now: 'National Energy Services Reunited', before: 'off Nasdaq from 2023-04 to 2024-10-22' },
});

const entryOf = symbol => Object.hasOwn(LISTINGS, symbol) ? LISTINGS[symbol] : undefined;

/** Chart time of the first session of the current listing; 0 when nothing limits the history. */
export const listingStart = symbol => { const since = entryOf(symbol)?.since; return since ? day(since) : HISTORY_FLOOR; };
/** Date of the final session of a delisted instrument. */
export const listingEnd = symbol => entryOf(symbol)?.last;
/** The session whose bars may be expected of a symbol: `session`, or its last one once delisted. */
export const lastSession = (symbol, session) => { const last = listingEnd(symbol); return last && last < session ? last : session; };
/** Whether the history of a symbol was reviewed, so breaks in it need no new review. */
export const reviewed = symbol => entryOf(symbol)?.since !== undefined || entryOf(symbol)?.kind === 'continuous';

/** The symbol of a stored series' key (seriesKey); undefined for an archived generation. */
export const symbolOf = series => { const [version, , , symbol] = series.split('|'); return version === 'v1' ? symbol : undefined; };

// In the 2,017 audited series no reviewed-legitimate stock lacks daily bars for more than 5 days, nor has more than 9
// placeholder bars in a row; the 18 cases above start at 63 days and 79 bars.
export const LONG_GAP_DAYS = 45;
export const PLACEHOLDER_RUN = 20;
/** A flat bar without volume, which Alpaca returns for days a ticker did not trade. */
export const isPlaceholder = bar => bar.volume === 0 && bar.open === bar.high && bar.high === bar.low && bar.low === bar.close;

/**
 * The newest point of some daily bars (oldest first) past which the ticker may belong to another instrument: a gap of
 * more than LONG_GAP_DAYS, or trading that starts after PLACEHOLDER_RUN placeholder bars. `newerTrades`: real trades
 * exist above these bars, so a run reaching their end counts too. Returns { index, kind, before, after }, where bars
 * from `index` on are safe, or undefined. Reviewed symbols never break.
 */
export function identityBreak(symbol, bars, newerTrades = false) {
  if (reviewed(symbol)) return undefined;
  let run = 0, end = 0; // The placeholder run being walked, and its newest bar.
  for (let i = bars.length - 1; i >= 0; i--) {
    if (!isPlaceholder(bars[i])) run = 0;
    else if (run && bars[i].close === bars[i + 1].close) run++;
    else { run = 1; end = i; }
    if (run >= PLACEHOLDER_RUN && (end < bars.length - 1 || newerTrades)) {
      return { index: end + 1, kind: 'placeholders', before: bars[end], after: bars[end + 1] };
    }
    if (i > 0 && bars[i].time - bars[i - 1].time > LONG_GAP_DAYS * 86_400) {
      return { index: i, kind: 'long-gap', before: bars[i - 1], after: bars[i] };
    }
  }
  return undefined;
}
