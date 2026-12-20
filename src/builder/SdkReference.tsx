import { useEffect, useRef, useState } from 'react';
import { Icon } from './BuilderToolbar.tsx';
import { kinds } from './scripts.ts';
import type { Kind } from './scripts.ts';
import { sdkEntries } from './sdkEntries.ts';
import './sdk-reference.css';

const guides: Record<Kind, string> = {
  Panel: 'Write a JSX function named Panel. Use the supplied eagle, ui, theme, bars, symbol, state and ta props. Return one JSX tree. Keep data requests inside the Eagle SDK.',
  Indicator: 'Use Pine v6 syntax supported by Eagle. Declare one indicator and plot the series. Choose overlay=true for price studies or false for a separate scale.',
  Metric: 'Write one expression of up to 240 characters. Use parentheses for grouping and && or || for conditions. A missing field or division by zero gives no result.',
};

function referenceText(kind: Kind) {
  return [
    'Eagle SDK 2.9.0 · ' + kind,
    guides[kind],
    ...sdkEntries.filter(entry => entry.kind === kind).map(entry =>
      entry.group + ' · ' + entry.name + '\n' + entry.description + '\n' + entry.code),
  ].join('\n\n');
}

export function SdkReference({ kind }: { kind: Kind }) {
  // Moving to a script of another kind should also switch the reference.
  return <Reference key={kind} initial={kind} />;
}

function Reference({ initial }: { initial: Kind }) {
  const [kind, setKind] = useState(initial);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(id: string, value: string) {
    window.clearTimeout(timer.current);
    setManual('');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      timer.current = window.setTimeout(() => setCopied(''), 1600);
    } catch {
      setCopied('');
      setManual(value);
    }
  }

  const search = query.trim().toLowerCase();
  const matches = sdkEntries.filter(entry => entry.kind === kind &&
    [entry.name, entry.group, entry.description, entry.code].join(' ').toLowerCase().includes(search));
  const groups: Record<string, typeof matches> = {};
  for (const entry of matches) (groups[entry.group] ??= []).push(entry);

  return <div className="eb-sdk">
    <div className="eb-sdk-tabs">
      {kinds.map(item => <button key={item} type="button" aria-pressed={kind === item}
        onClick={() => { setKind(item); setQuery(''); setManual(''); }}>
        <Icon name={item} size={14}/>{item}
      </button>)}
      <button type="button" className="eb-sdk-copy" aria-label={'Copy ' + kind + ' reference'}
        title={'Copy the full ' + kind + ' reference'}
        onClick={() => copy(kind, referenceText(kind))}>
        <Icon name={copied === kind ? 'check' : 'copy'} size={14}/>
        {copied === kind ? 'Copied' : 'Copy'}
      </button>
    </div>
    <div className="eb-sdk-search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15" aria-hidden="true">
        <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>
      </svg>
      <input aria-label="Search SDK" autoComplete="off" spellCheck={false} value={query} placeholder="Search functions, fields and snippets"
        onChange={event => setQuery(event.target.value)} />
      {query && <button aria-label="Clear search" type="button" onClick={() => setQuery('')}><Icon name="close"/></button>}
    </div>
    {manual && <div className="eb-sdk-manual">
      <label>Clipboard unavailable. Select and copy the text below.
        <textarea readOnly value={manual} onFocus={event => event.target.select()} />
      </label>
      <button aria-label="Dismiss copy text" type="button" onClick={() => setManual('')}><Icon name="close"/></button>
    </div>}
    <div className="eb-sdk-results" key={kind + '/' + search}>
      {!matches.length && <p role="status">No matches in {kind}. Try another term or switch tabs.</p>}
      {Object.entries(groups).map(([group, entries]) => <section key={group}>
        <h3>{group}<span>{entries.length}</span></h3>
        {entries.map(entry => <div className="eb-sdk-entry" key={entry.name}>
          <details open={entry === matches[0] || matches.length <= 3}>
            <summary>
              <Icon name="down" size={12}/>
              <code>{entry.name}</code>
              <span>{entry.description}</span>
            </summary>
            <pre><code>{entry.code}</code></pre>
          </details>
          <button type="button" aria-label={'Copy ' + entry.name} title={'Copy ' + entry.name + ' snippet'}
            onClick={() => copy(entry.name, entry.code)}>
            <Icon name={copied === entry.name ? 'check' : 'copy'} size={15}/>
          </button>
        </div>)}
      </section>)}
    </div>
  </div>;
}
