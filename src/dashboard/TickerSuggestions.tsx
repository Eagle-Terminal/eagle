import { useId, useLayoutEffect, useRef, useState } from 'react';
import { searchAssets, type SearchAsset } from '../assetSearch.ts';
import { normalizeSearch } from './SearchField.tsx';

export function TickerSuggestions({ value, onChange, symbols, validTickers, invalid, normalizePaste }: {
  value: string; onChange: (value: string) => void; symbols: readonly SearchAsset[];
  validTickers: boolean; invalid: boolean;
  normalizePaste: (text: string) => string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const nextCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(true);
  const [cursor, setCursor] = useState<number | null>(null);
  const prefix = value.slice(0, caret);
  const phrase = prefix.match(/[^,;]+$/)?.[0].trimStart() ?? '';
  const token = prefix.match(/[^,;\s]+$/)?.[0] ?? '';
  const phraseResults = open ? searchAssets(symbols, phrase, 12) : [];
  const usePhrase = phraseResults.length > 0;
  const results = usePhrase ? phraseResults : open && token !== phrase ? searchAssets(symbols, token, 12) : [];
  const active = Math.min(cursor ?? 0, results.length - 1);

  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);

  function replaceValue(value: string, caret: number) {
    nextCaret.current = caret;
    setCaret(caret);
    setCursor(null);
    onChange(value);
  }

  function choose(symbol: string) {
    const before = prefix.slice(0, prefix.length - (usePhrase ? phrase.length : token.length));
    const after = value.slice(caret).replace(usePhrase ? /^[^,;]*/ : /^[^,;\s]+/, '');
    const separator = after ? '' : ', ';
    const next = before + symbol + separator;
    setOpen(false);
    replaceValue(next + after, next.length);
  }

  function moveSuggestion(delta: number) {
    const index = Math.max(0, Math.min(results.length - 1, active + delta));
    setCursor(index);
    list.current?.querySelectorAll('button')[index]?.scrollIntoView?.({ block: 'nearest' });
  }

  return <div className="market-ticker-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
      setCursor(null);
    }
  }}>
    <div className="market-ticker-entry">
      <input ref={field} role="combobox" aria-label="Tickers" placeholder="Search by ticker or name" value={value}
        autoComplete="off" spellCheck={false} aria-autocomplete="list" aria-expanded={results.length > 0}
        aria-controls={results.length ? listId : undefined} aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid} onFocus={() => setOpen(true)} onSelect={event => {
          const next = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
          if (next !== caret) {
            setCaret(next);
            setCursor(null);
          }
        }} onPaste={event => {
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
          setCursor(null);
          setOpen(true);
          onChange(event.target.value);
        }} onKeyDown={event => {
          if (event.nativeEvent.isComposing || active < 0) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
            setCursor(null);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            moveSuggestion(event.key === 'ArrowDown' ? 1 : -1);
          } else if (event.key === 'Enter') {
            const asset = results[active];
            const query = normalizeSearch(usePhrase ? phrase : token);
            const matchesTicker = [asset.ticker, asset.alias].some(value => value && normalizeSearch(value).includes(query));
            if (cursor !== null || !validTickers || !matchesTicker) {
              event.preventDefault();
              choose(asset.ticker);
            }
          }
        }} />
      <button type="submit" disabled={!validTickers}>Add</button>
    </div>
    {results.length > 0 && <div ref={list} id={listId} className="market-ticker-suggestions asset-search-results" role="listbox" aria-label="Ticker suggestions">
      {results.map((asset, index) => <button type="button" role="option" tabIndex={-1}
        id={`${listId}-${index}`} key={asset.ticker} aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onMouseEnter={() => setCursor(index)} onClick={() => choose(asset.ticker)}>
        <strong>{asset.ticker}</strong><span title={asset.name}>{asset.name ?? asset.theme ?? ''}</span>
      </button>)}
    </div>}
  </div>;
}
