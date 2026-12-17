import { useState } from 'react';
import { easternCalendarDate } from './calendarDates.ts';
import { useJournalPrices } from './useJournalPrices.ts';
import { validJournalSymbol } from './journalLibrary.ts';
import type { JournalSnapshot } from './journalLibrary.ts';
import type { MarketHistory } from './marketHistory.ts';
import { JournalChart } from './JournalChart.tsx';

export function SnapshotPicker({ history, initial, onSave, onCancel }: {
  history?: MarketHistory; initial?: string; onSave: (snapshot: JournalSnapshot) => Promise<boolean>; onCancel: () => void;
}) {
  const [ticker, setTicker] = useState(initial ?? '');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
  const symbol = ticker.trim().toUpperCase();
  const prices = useJournalPrices(history, symbol).slice(-120);
  return <form className="journal-form journal-snapshot-picker" onSubmit={async event => {
    event.preventDefault();
    if (saving || !validJournalSymbol(symbol) || !prices.length) return;
    setSaving(true);
    const saved = await onSave({ ticker: symbol, capturedOn: easternCalendarDate(), prices });
    setSaving(false);
    setFailure(!saved);
    if (saved) onCancel();
  }}>
    <label>Chart Symbol
      <input value={ticker} maxLength={12} onChange={event => setTicker(event.target.value)} />
    </label>
    <JournalChart label={symbol + ' daily chart preview'} points={prices} empty="No daily history for this symbol." />
    {failure && <span role="alert">Could not save this chart.</span>}
    <div className="journal-bar"><button type="submit" className="journal-primary" disabled={saving || !prices.length}>Save Chart</button>
      <button type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}
