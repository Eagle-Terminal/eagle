import { useId, useRef, useState } from 'react';
import { validTicker } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { amountIn, calculateKelly, calculatePosition, kellyFractions, positionQuote } from './positionSize.ts';
import type { PositionSizeSettings } from './positionSize.ts';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('en-US');
const inputFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 12 });
const normalizeTicker = (value: string) => value.trim().toUpperCase();

function NumberField({ label, unit, value, disabled, update }: {
  label: string;
  unit?: string;
  value?: number;
  disabled?: boolean;
  update: (value: number | undefined) => void;
}) {
  const formatted = value === undefined ? '' : inputFormat.format(value);
  return <label className="position-size-input">
    {unit && <span aria-hidden="true">{unit}</span>}
    <input key={value} type="text" inputMode="decimal" aria-label={label}
      placeholder="—" defaultValue={formatted} disabled={disabled}
      onBlur={({ currentTarget: input }) => {
        const raw = input.value.trim();
        if (raw === formatted) return;
        const next = raw === '' ? undefined : Number(raw.replaceAll(',', ''));
        const valid = /^-?(?:\d+(?:\.\d*)?|\.\d+)$|^-?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(raw);
        if (next !== undefined && (!valid || !Number.isFinite(next) || Math.abs(next) > 1e15)) {
          input.value = formatted;
          return;
        }
        input.value = next === undefined ? '' : inputFormat.format(next);
        if (next !== value) update(next);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          const form = event.currentTarget.form;
          event.currentTarget.blur();
          form?.requestSubmit();
        }
      }} />
  </label>;
}

export function PositionSizePanel({ settings, market, update }: {
  settings: PositionSizeSettings;
  market: MarketData;
  update: (changes: Partial<PositionSizeSettings>) => Promise<boolean>;
}) {
  const tickerInput = useRef<HTMLInputElement>(null);
  const [quoteMessage, setQuoteMessage] = useState('');
  const [tickerDraft, setTickerDraft] = useState<string>();
  const symbolId = useId();
  const fractionName = useId();
  const result = settings.calculated ? calculatePosition(settings) : undefined;
  const kelly = calculateKelly(settings);
  const entry = settings.entry ?? 0;
  const field = (label: string, key: 'account' | 'entry' | 'winRate' | 'averageWin' | 'averageLoss', unit: string) =>
    <div className="position-size-row"><span>{label}</span>
      <NumberField label={label} unit={unit} value={settings[key]} update={value => update({ [key]: value })} />
    </div>;
  const budget = (label: string, key: 'risk' | 'cap') => <div className="position-size-row">
    <span>{label}</span>
    <div className="position-size-pair">
      {(['dollars', 'percent'] as const).map(unit => <NumberField key={unit} label={`${label} in ${unit}`}
        unit={unit === 'dollars' ? '$' : '%'} value={amountIn(settings[key], unit, settings.account)}
        update={value => update({ [key]: value === undefined ? undefined : { unit, value } })} />)}
    </div>
  </div>;
  const price = (label: string, key: 'target' | 'stop', direction: number) => {
    const value = settings[key];
    return <div className="position-size-row">
      <span>{label}</span>
      <div className="position-size-pair">
        <NumberField label={`${label} in dollars`} unit="$" value={value}
          update={next => update({ [key]: next })} />
        <NumberField label={`${label} in percent`} unit="%" disabled={entry <= 0}
          value={entry > 0 && value !== undefined ? direction * (value - entry) / entry * 100 : undefined}
          update={percentage => update({ [key]: percentage === undefined ? undefined : entry * (1 + direction * percentage / 100) })} />
      </div>
    </div>;
  };
  function getQuote() {
    const symbol = normalizeTicker(tickerInput.current?.value ?? '');
    if (!validTicker(symbol)) {
      setQuoteMessage('Enter a valid symbol first.');
      return;
    }
    const quote = positionQuote(market, symbol);
    if (quote === undefined) {
      setQuoteMessage(`No quote available for ${symbol}. Enter a price manually.`);
      return;
    }
    setQuoteMessage('');
    update({ symbol, entry: quote });
  }

  return <div className="position-size">
    <form className="position-size-form" noValidate onSubmit={event => {
      event.preventDefault();
      update({ calculated: true });
    }}>
      {field('Account Size', 'account', '$')}
      <details className="position-size-kelly">
        <summary>Kelly Criterion</summary>
        <div className="position-size-form">
          {field('Win Rate', 'winRate', '%')}
          {field('Average Win', 'averageWin', '$')}
          {field('Average Loss', 'averageLoss', '$')}
          <dl className="position-size-results">
            <div><dt>Full Kelly estimate</dt><dd>{kelly ? `${kelly.full.toFixed(2)}%` : '—'}</dd></div>
            <div><dt>Selected risk</dt><dd>{kelly ? `${kelly.percent.toFixed(2)}%${kelly.dollars === undefined ? '' : ` · ${money.format(kelly.dollars)}`}` : '—'}</dd></div>
          </dl>
          <fieldset className="position-size-fractions">
            <legend>Risk fraction</legend>
            {(Object.keys(kellyFractions) as Array<keyof typeof kellyFractions>).map(fraction => <label key={fraction}>
              <input type="radio" name={fractionName} checked={settings.fraction === fraction}
                onChange={() => update({ fraction })} />
              {fraction}
            </label>)}
          </fieldset>
          <button type="button" disabled={!kelly || kelly.percent <= 0} onClick={() => {
            if (kelly) update({ risk: { unit: 'percent', value: kelly.percent } });
          }}>Use this risk</button>
          <p className="position-size-note">This estimate uses a simplified two-outcome model. Actual losses can exceed your stop.</p>
        </div>
      </details>
      {budget('Equity at Risk per Position', 'risk')}
      {budget('Max Position Size Allowed', 'cap')}
      {price('Profit Taking Price', 'target', 1)}
      {price('Stop Loss Exit Price', 'stop', -1)}
      {field('Entry Point', 'entry', '$')}
      <div className="position-size-row">
        <label htmlFor={symbolId}>Symbol</label>
        <div className="position-size-quote">
          <label className="position-size-input">
            <input id={symbolId} key={settings.symbol} ref={tickerInput} type="text"
              maxLength={12} placeholder="Ticker" defaultValue={settings.symbol ?? ''}
              autoComplete="off" spellCheck={false} onChange={event => {
                setTickerDraft(event.currentTarget.value);
                setQuoteMessage('');
              }}
              onBlur={async ({ currentTarget: input }) => {
                const draft = input.value;
                const symbol = normalizeTicker(draft);
                if (symbol && !validTicker(symbol)) {
                  setQuoteMessage('Enter a valid symbol.');
                  return;
                }
                input.value = symbol;
                if (symbol !== (settings.symbol ?? '')) {
                  await update({ symbol: symbol || undefined, ...(settings.symbol ? { entry: undefined } : {}) });
                }
                setTickerDraft(current => current === draft ? undefined : current);
              }} />
          </label>
          <button type="button" disabled={!validTicker(normalizeTicker(tickerDraft ?? settings.symbol ?? ''))} onClick={getQuote}>Get Quote</button>
        </div>
      </div>
      {quoteMessage && <p className="position-size-message" role="status">{quoteMessage}</p>}
      <button className="position-size-primary" type="submit">Calculate</button>
    </form>

    <h3 className="position-size-heading">Results</h3>
    {!result && <p className="position-size-note">Enter the values and select Calculate.</p>}
    {result && ('error' in result ? <p className="position-size-message" role="status">{result.error}</p> :
      <dl className="position-size-results position-size-position" aria-live="polite">
        <div className="position-size-shares"><dt>Position Size (Shares)</dt><dd>{quantity.format(result.shares)}</dd></div>
        <div><dt>Position Value</dt><dd>{money.format(result.value)}</dd></div>
        <div><dt>$ at Risk</dt><dd>{money.format(result.risk)}</dd></div>
        <div><dt>R Multiple</dt><dd>{result.multiple === undefined ? '—' : `${result.multiple.toFixed(2)}R`}</dd></div>
      </dl>)}

  </div>;
}
