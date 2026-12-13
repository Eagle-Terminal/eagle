import { useLayoutEffect, useRef, useState } from 'react';
import { searchAssets, type SearchAsset } from '../assetSearch.ts';
import { normalizeSearch } from './SearchField.tsx';

export function TickerSuggestions({ value, onChange, symbols, validTickers, invalid, normalizePaste }: {
  value: string; onChange: (value: string) => void; symbols: readonly SearchAsset[];
  validTickers: boolean; invalid: boolean;
  normalizePaste: (text: string) => string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(true);
  const prefix = value.slice(0, caret);
  const phrase = prefix.match(/[^,;]+$/)?.[0].trimStart() ?? '';
  const token = prefix.match(/[^,;\s]+$/)?.[0] ?? '';
  const phraseResults = open ? searchAssets(symbols, phrase, 12) : [];
  const usePhrase = phraseResults.length > 0;
  const results = usePhrase ? phraseResults : open && token !== phrase ? searchAssets(symbols, token, 12) : [];

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  function replaceValue(value: string, caret: number) {
    nextCaret.current = caret;
    setCaret(caret);
    onChange(value);
  }

  function choose(symbol: string) {
    const before = prefix.slice(0, prefix.length - (usePhrase ? phrase.length : token.length));
    const after = value.slice(caret).replace(usePhrase ? /^[^,;]*/ : /^[^,;\s]+/, '');
    const separator = after ? '' : ', ';
    const next = before + symbol + separator;
    replaceValue(next + after, next.length);
  }

  function moveSuggestion(target: EventTarget | null, delta: number) {
    const buttons = Array.from(field.current?.parentElement?.querySelectorAll('button') ?? []);
    const index = buttons.findIndex(button => button === target);
    if (delta < 0 && index === 0) field.current?.focus();
    else buttons[index < 0 ? 0 : (index + delta) % buttons.length]?.focus();
  }

  return <div className="market-ticker-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape' && open && results.length) {
      event.stopPropagation();
      field.current?.focus();
      setOpen(false);
    }
    if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      moveSuggestion(event.target, event.key === 'ArrowDown' ? 1 : -1);
    }
  }}>
    <input ref={field} aria-label="Tickers" placeholder="Search by ticker or name" value={value}
      aria-invalid={invalid} onFocus={() => setOpen(true)} onSelect={event => setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
      onPaste={event => {
        const text = event.clipboardData.getData('text/plain');
        const pasted = normalizePaste(text);
        if (pasted === text) return;
        event.preventDefault();
        const { selectionStart, selectionEnd } = event.currentTarget;
        const before = value.slice(0, selectionStart ?? value.length) + pasted;
        setOpen(true);
        replaceValue(before + value.slice(selectionEnd ?? value.length), before.length);
      }} onChange={event => {
        setCaret(event.target.selectionStart ?? event.target.value.length);
        setOpen(true);
        onChange(event.target.value);
      }} onKeyDown={event => {
        const first = results[0];
        const query = normalizeSearch(usePhrase ? phrase : token);
        const matchesTicker = first && [first.ticker, first.alias].some(value => value && normalizeSearch(value).includes(query));
        if (event.key === 'Enter' && first && (!validTickers || !matchesTicker)) {
          event.preventDefault();
          choose(first.ticker);
        }
      }} />
    {results.length > 0 && <div className="market-search-results market-ticker-suggestions" role="group" aria-label="Ticker suggestions">
      {results.map(asset => <button type="button" key={asset.ticker} onClick={() => choose(asset.ticker)}>
        <strong>{asset.ticker}</strong><span title={asset.name}>{asset.name ?? asset.theme ?? ''}</span>
      </button>)}
    </div>}
  </div>;
}
