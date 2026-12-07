import { useMemo, useState } from 'react';
import { normalizeSearch } from './SearchField.tsx';
import { WatchSearch } from './WatchSearch.tsx';
import { validTicker } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { positionSizeResult, resolvePositionSizePair } from './positionSize.ts';
import type { PositionSizePair, PositionSizeSettings } from './positionSize.ts';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const integer = new Intl.NumberFormat('en-US');
const ratio = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function NumberBox({ name, unit, value, onChange }: { name: string; unit: string; value: string; onChange: (value: string) => void }) {
  return <label className="position-size-input">
    <span aria-hidden="true">{unit}</span>
    <input type="number" step="any" min="0" inputMode="decimal" aria-label={name} value={value}
      onChange={event => onChange(event.currentTarget.value)} />
  </label>;
}

const inputText = (value: number) => Number.isFinite(value) ? String(value) : '';
const pairs = [
  { key: 'risk', label: 'Equity at Risk Per Position', kind: 'budget' },
  { key: 'limit', label: 'Max Position Size Allowed', kind: 'budget' },
  { key: 'target', label: 'Profit Taking Price', kind: 'target' },
  { key: 'stop', label: 'Stop Loss Exit Price', kind: 'stop' },
] as const;

export function PositionSizeCalculator({ data, selected, settings, onSettings }: {
  data: MarketData;
  selected: string | null;
  settings: PositionSizeSettings;
  onSettings: (settings: PositionSizeSettings) => void;
}) {
  const [message, setMessage] = useState('');
  const symbol = settings.symbol ?? selected ?? '';
  const ticker = symbol.trim().toUpperCase();
  const calculation = positionSizeResult(settings);
  const result = settings.calculated ? calculation.result : undefined;
  const symbols = useMemo(() => [...new Set([
    ...data.lists.flatMap(list => list.symbols), ...Object.keys(data.watchMetrics ?? {}), ...Object.keys(data.companies ?? {}),
  ])].sort(), [data.lists, data.watchMetrics, data.companies]);

  function edit(changes: Partial<PositionSizeSettings>) {
    setMessage('');
    onSettings({ ...settings, ...changes, calculated: undefined });
  }

  function editSymbol(value: string) {
    edit({ symbol: value, entry: normalizeSearch(value) === normalizeSearch(symbol) ? settings.entry : '' });
  }

  function quote() {
    const value = data.watchMetrics?.[ticker]?.PRICE;
    if (value === undefined || !Number.isFinite(value) || value <= 0) {
      setMessage('No quote available for ' + ticker + '.');
      return;
    }
    edit({ entry: String(value), symbol: ticker });
  }

  const search = normalizeSearch(symbol);
  return <div className="position-size-scroll">
    <section className="position-size-calculator" aria-label="Position Size Calculator">
      <form className="position-size-form" noValidate onSubmit={event => {
        event.preventDefault();
        if (!calculation.result) { setMessage(calculation.error); return; }
        setMessage('');
        onSettings({ ...settings, symbol: ticker || undefined, calculated: true });
      }}>
        <div className="position-size-row">
          <span>Account Size</span>
          <NumberBox name="Account size in dollars" unit="$" value={settings.account} onChange={account => edit({ account })} />
        </div>
        {pairs.map(({ key, label, kind }) => {
          const pair = settings[key];
          const values = resolvePositionSizePair(pair, kind === 'budget' ? settings.account : settings.entry, kind);
          function setPair(unit: PositionSizePair['unit'], amount: string) {
            edit({ [key]: { unit, amount } });
          }
          return <div className="position-size-row" key={key}>
            <span>{label}</span>
            <NumberBox name={label + ' in dollars'} unit="$" value={pair.unit === 'dollars' ? pair.amount : inputText(values.dollars)}
              onChange={amount => setPair('dollars', amount)} />
            <NumberBox name={label + ' in percent'} unit="%" value={pair.unit === 'percent' ? pair.amount : inputText(values.percent)}
              onChange={amount => setPair('percent', amount)} />
          </div>;
        })}
        <div className="position-size-row">
          <span>Entry Point</span>
          <NumberBox name="Entry point in dollars" unit="$" value={settings.entry}
            onChange={entry => edit({ entry, symbol: settings.symbol ?? selected ?? undefined })} />
        </div>
        <div className="position-size-quote">
          <WatchSearch label="Symbol" placeholder="Symbol" value={symbol} onChange={editSymbol} results={symbols.flatMap(key => {
            const detail = data.companies?.[key]?.theme ?? '';
            return normalizeSearch(key + ' ' + detail).includes(search)
              ? [{ key, title: key, detail, choose: () => editSymbol(key) }] : [];
          })} />
          <button type="button" className="market-compact-button" disabled={!validTicker(ticker)} onClick={quote}>Get Quote</button>
        </div>
        <div className="position-size-actions">
          <button type="submit" className="market-compact-button">Calculate</button>
          {message && <small role="status">{message}</small>}
        </div>
      </form>
      <section className="position-size-results" aria-label="Results" aria-live="polite">
        <h3>Results</h3>
        {result ? <dl>
          <div className="position-size-shares"><dt>Position Size (Shares)</dt><dd>{integer.format(result.shares)}</dd></div>
          <div><dt>Position Value</dt><dd>{currency.format(result.positionValue)}</dd></div>
          <div><dt>$ at Risk</dt><dd>{currency.format(result.moneyAtRisk)}</dd></div>
          <div><dt>R Multiple</dt><dd>{ratio.format(result.r)}</dd></div>
        </dl> : <p className="empty-list">Enter the values and calculate.</p>}
      </section>
    </section>
  </div>;
}
