import { useEffect, useMemo, useRef } from 'react';
import { exchangeInstant } from '../chart/barAggregation.ts';
import type { Bar } from '../chart/barAggregation.ts';
import { historyPilot, historySymbolFor } from '../chart/historyPilot.ts';
import { isCryptoSymbol } from '../chart/historyUniverse.ts';
import { useLiveSessions } from '../chart/liveSession.ts';
import type { RemoteEvent } from '../useWorkspace.ts';
import { assetAlertIsExpired, checkAssetAlerts } from './assetAlerts.ts';
import type { AssetAlert } from './assetAlerts.ts';

type Cursor = { rule: AssetAlert; start: number; minute?: number; price?: number; done?: boolean };
const fields = new Set(['PRICE', 'OPEN', 'HIGH', 'LOW', 'VOLUME']);

// Match the private monitor's closed-minute semantics. Earlier bars only establish the baseline.
export function observeMinutes(cursor: Cursor, bars: readonly Bar[], crypto: boolean, now: number) {
  const events: RemoteEvent[] = [];
  const { rule } = cursor;
  const from = cursor.minute === undefined ? 0 : bars.findLastIndex(bar => bar.time <= cursor.minute!) + 1;
  for (let i = from; i < bars.length; i++) {
    const bar = bars[i];
    if (cursor.done || bar.time <= (cursor.minute ?? -Infinity)) continue;
    const at = ((crypto ? bar.time : exchangeInstant(bar.time)) + 60) * 1000;
    if (!Number.isSafeInteger(at) || at > now) break;
    const previous = cursor.price;
    cursor.minute = bar.time;
    cursor.price = bar.close;
    if (previous === undefined || at <= Math.max(cursor.start, rule.createdAt ?? 0)) continue;
    const values = { PRICE: bar.close, HIGH: bar.high, LOW: bar.low, OPEN: bar.open, VOLUME: bar.volume };
    const crossed = checkAssetAlerts([rule], [], { [rule.symbol]: { PRICE: previous } }, { [rule.symbol]: values }, at);
    if (!crossed) continue;
    cursor.done = rule.duration === 'once';
    events.push({ rule, ruleId: rule.id, trigger: crossed.history[0], complete: cursor.done, seq: at });
  }
  return events;
}

export function useLocalAlerts(rules: AssetAlert[] | undefined, receive: (events: RemoteEvent[]) => unknown) {
  const cursors = useRef(new Map<string, Cursor>());
  const selected = useMemo(() => historyPilot ? (rules ?? []).flatMap(rule => {
    const symbol = historySymbolFor(rule.symbol);
    return symbol && !rule.completed && rule.enabled !== false && !assetAlertIsExpired(rule, Date.now()) &&
      rule.conditions?.every(c => fields.has(c.field)) !== false ? [{ rule, symbol }] : [];
  }) : [], [rules]);
  const sessions = useLiveSessions(selected.map(item => item.symbol));
  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, Cursor>();
    const events: RemoteEvent[] = [];
    for (const { rule, symbol } of selected) {
      const current = cursors.current.get(rule.id);
      const cursor = current?.rule === rule ? current : { rule, start: now };
      next.set(rule.id, cursor);
      const bars = sessions.get(symbol)?.bars;
      if (bars?.length) events.push(...observeMinutes(cursor, bars, isCryptoSymbol(symbol), now));
    }
    cursors.current = next;
    if (events.length) void receive(events);
  }, [selected, sessions, receive]);
}
