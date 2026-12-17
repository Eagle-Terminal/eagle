import { useMemo, useState } from 'react';
import { normalizeSearch } from './SearchField.tsx';
import { WatchSearch } from './WatchSearch.tsx';
import { validTicker } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import { alertDurations, alertExpiry, assetAlertIsExpired, maxAlertConditions } from './assetAlerts.ts';
import type { AlertDirection, AlertDuration, AssetAlert, AssetAlertDraft } from './assetAlerts.ts';

const fieldLabels: Record<string, string> = {
  PCT_D: 'Daily Change %', PCT_WTD: 'Week-to-Date Change %', ADR: 'Average Daily Range %',
  PRICE: 'Last Price', VOLUME: 'Volume', MARKET_CAP: 'Market Cap', REL_VOLUME: 'Relative Volume', RS: 'Relative Strength',
};

function alertFieldLabel(key: string) {
  return Object.hasOwn(fieldLabels, key) ? fieldLabels[key] : key.replaceAll('_', ' ');
}

type ConditionInput = { id: string; field: string; direction: AlertDirection; value: string };
const number = (input: string) => input.trim() ? Number(input) : NaN;
const choices = Object.entries(alertDurations) as [AlertDuration, string][];

export function AssetAlertForm({ data, symbol, alert, apply, onClose }: {
  data: MarketData; symbol?: string; alert?: AssetAlert; apply: ApplyAction; onClose: () => void;
}) {
  const [ticker, setTicker] = useState(alert?.symbol ?? symbol ?? '');
  const [direction, setDirection] = useState<AlertDirection>(alert?.direction ?? 'above');
  const [price, setPrice] = useState(alert ? String(alert.price) : '');
  const [duration, setDuration] = useState<AlertDuration>(alert?.duration ?? 'forever');
  const [note, setNote] = useState(alert?.note ?? '');
  const [popUp, setPopUp] = useState(alert?.popUp !== false);
  const [rules, setRules] = useState<ConditionInput[]>(() => (alert?.conditions ?? []).map((rule, index) =>
    ({ ...rule, id: String(index), value: String(rule.value) })));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const term = normalizeSearch(ticker);
  const symbols = useMemo(() => [...new Set([
    ...data.lists.flatMap(list => list.symbols), ...Object.keys(data.watchMetrics ?? {}), ...Object.keys(data.companies ?? {}),
  ])].sort(), [data.lists, data.watchMetrics, data.companies]);
  const keys = useMemo(() => [...new Set(['PRICE', 'OPEN', 'HIGH', 'LOW', 'VOLUME', ...Object.values(data.watchMetrics ?? {}).flatMap(Object.keys)])]
    .sort((a, b) => alertFieldLabel(a).localeCompare(alertFieldLabel(b))), [data.watchMetrics]);
  const results = symbols.flatMap(key => {
    const detail = data.companies?.[key]?.theme ?? '';
    return normalizeSearch(key + ' ' + detail).includes(term) ? [{ key, title: key, detail, choose: () => setTicker(key) }] : [];
  });
  const cleanTicker = ticker.trim().toUpperCase();
  const valid = validTicker(cleanTicker) && number(price) > 0 && Number.isFinite(number(price)) &&
    rules.every(rule => keys.includes(rule.field) && Number.isFinite(number(rule.value)));
  const updateRule = (id: string, changes: Partial<ConditionInput>) =>
    setRules(current => current.map(rule => rule.id === id ? { ...rule, ...changes } : rule));

  return <form className="asset-alert-form" onSubmit={async event => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setFailed(false);
    const now = Date.now();
    const changes: AssetAlertDraft = {
      symbol: cleanTicker, direction, price: number(price), duration, note: note.trim() || undefined, popUp,
      createdAt: alert?.createdAt ?? now,
      expiresAt: alert && alert.duration === duration && !assetAlertIsExpired(alert, now) ? alert.expiresAt : alertExpiry(duration, now),
      conditions: rules.map(rule => ({ field: rule.field, direction: rule.direction, value: number(rule.value) })),
    };
    const saved = await apply(alert
      ? { type: 'edit-asset-alert', id: alert.id, changes }
      : { type: 'add-asset-alert', alert: { id: crypto.randomUUID(), ...changes } });
    if (saved) onClose();
    else { setSaving(false); setFailed(true); }
  }}>
    <strong>{alert ? 'Edit Alert' : 'Create Alert'}</strong>
    <WatchSearch label="Symbol" placeholder="Search symbol" value={ticker} onChange={setTicker} results={results} />
    <div className="asset-alert-fields">
      <label>Condition<select value={direction} onChange={event => setDirection(event.currentTarget.value as AlertDirection)}>
        <option value="above">Rise above</option><option value="below">Fall below</option>
      </select></label>
      <label>Target price<input aria-label="Target price" type="number" min="0" step="any" required value={price} onChange={event => setPrice(event.currentTarget.value)} /></label>
    </div>
    {rules.map(rule => {
      const field = alertFieldLabel(rule.field);
      const query = normalizeSearch(field);
      return <fieldset key={rule.id}>
        <legend>AND</legend>
        <WatchSearch label="Search by data point" placeholder="Search by data point" value={field}
          onChange={value => updateRule(rule.id, { field: value })}
          results={keys.filter(key => normalizeSearch(alertFieldLabel(key) + ' ' + key).includes(query)).map(key => ({
            key, title: alertFieldLabel(key), detail: '', choose: () => updateRule(rule.id, { field: key }),
          }))} />
        <div className="asset-alert-fields">
          <label>Comparison<select value={rule.direction} onChange={event => updateRule(rule.id, { direction: event.currentTarget.value as AlertDirection })}>
            <option value="above">Greater than</option><option value="below">Less than</option>
          </select></label>
          <label>Value<input type="number" step="any" required value={rule.value} onChange={event => updateRule(rule.id, { value: event.currentTarget.value })} /></label>
        </div>
        <button type="button" className="asset-alert-secondary" onClick={() => setRules(current => current.filter(item => item.id !== rule.id))}>Remove Condition</button>
      </fieldset>;
    })}
    {keys.length > 0 && rules.length < maxAlertConditions && <button type="button" className="asset-alert-secondary"
      onClick={() => setRules(current => [...current, { id: crypto.randomUUID(), field: '', direction: 'above', value: '' }])}>+ Add Condition</button>}
    <label>Duration<select value={duration} onChange={event => setDuration(event.currentTarget.value as AlertDuration)}>
      {choices.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>
    <label>Note<textarea value={note} maxLength={500} rows={2} placeholder="Optional" onChange={event => setNote(event.currentTarget.value)} /></label>
    <label className="asset-alert-popup"><input type="checkbox" checked={popUp} onChange={event => setPopUp(event.currentTarget.checked)} />Pop up</label>
    {failed && <small role="alert">Could not save this alert.</small>}
    <button className="asset-alert-submit" type="submit" disabled={!valid || saving}>{alert ? 'Save Alert' : 'Create Alert'}</button>
  </form>;
}
