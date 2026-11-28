import { useState } from 'react';
import type { MarketData } from './marketData.ts';
import { marketStock } from './marketData.ts';

export type UpdateMarket = (update: (current: MarketData) => MarketData) => Promise<boolean>;

const metrics = [
  ['Composite Rating', 'EPS Rating', 'RS Rating', '3 Month RS', '6 Month RS', 'Group RS Rating', 'Acc/Dis Rating', 'SMR Rating',
    'U/D Vol Ratio', 'Alpha', 'Beta', 'Dividend Yield', 'Ex-Div Date', 'Shares in Float', 'Short Interest Float'],
  ['EPS Growth Rate', 'Earnings Surprise', 'Earnings Stability', 'Sales Growth Rate', 'PreTax Margin', 'Return on Equity',
    'Cash Flow', 'Debt', 'R&D', 'P/E', 'Forward P/E', 'Price Sales', 'Mutual Fund %', 'Short Interest'],
];
const quarterly = ['Q3 2026', 'Q2 2026', 'Q1 2026', 'Q4 2025', 'Q3 2025', 'Q2 2025', 'Q1 2025', 'Q4 2024'];
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function FundamentalsPanel({ symbol }: { symbol: string | null }) {
  const stock = symbol ? marketStock(symbol) : undefined;
  const values = stock ? [
    [stock.rating, stock.rating - 4, stock.rating + 3, stock.rating - 6, stock.rating - 8, stock.rating + 1, 'B', 'A',
      '1,14', '0,8', '1,2', '1,5%', '—', '52 M', '3,2%'],
    ['12,4%', '4,6%', 'B', '8,2%', '16,8%', '14,2%', '0,42 B', '1,7 B', '0,12 B', '24,6', '22,4', '3,2', '18,1%', '2,1 M'],
  ] : undefined;

  return <div className="market-fundamentals">
    <table className="market-quarterly" aria-label="Resultados trimestrais">
      <thead><tr>{['Quarter', 'EPS', '% Chg', 'Sales (B)', '% Chg'].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{quarterly.map((quarter, index) => {
        const cells = [quarter, number.format((stock?.rating ?? 0) / 30 - index * 0.16), `${13 - index}%`, number.format(4.5 - index * 0.18), `${9 - index}%`];
        return <tr key={quarter}>{cells.map((value, cell) => <td key={cell}>{stock ? value : '—'}</td>)}</tr>;
      })}</tbody>
    </table>
    <div className="market-metrics">{metrics.map((column, side) => <dl key={side}>
      {column.map((label, index) => <div key={label}><dt title={label}>{label}</dt><dd>{values?.[side][index] ?? '—'}</dd></div>)}
    </dl>)}</div>
    <footer>{symbol ? `${symbol} · Dados fictícios` : 'Selecione um ativo na Watchlist.'}</footer>
  </div>;
}

export function NotesPanel({ symbol, notes, selectSymbol, update }: {
  symbol: string | null;
  notes: MarketData['notes'];
  selectSymbol: (symbol: string) => void;
  update: UpdateMarket;
}) {
  const [all, setAll] = useState(false);

  return <div className="market-notes">
    {all ? <>
      <div className="market-tools">
        <button type="button" onClick={() => setAll(false)}>Voltar</button>
      </div>
      <div className="market-note-list">
        {!Object.keys(notes).length && <p>Nenhuma nota salva.</p>}
        {Object.entries(notes).sort(([left], [right]) => left.localeCompare(right)).map(([ticker, note]) =>
          <button type="button" key={ticker} onClick={() => { selectSymbol(ticker); setAll(false); }}>
            <strong>{ticker}</strong><span>{note}</span>
          </button>)}
      </div>
    </> : <NoteEditor key={symbol} symbol={symbol} saved={symbol ? notes[symbol] ?? '' : ''}
      onAll={() => setAll(true)} update={update} />}
  </div>;
}

function NoteEditor({ symbol, saved, onAll, update }: {
  symbol: string | null; saved: string; onAll: () => void; update: UpdateMarket;
}) {
  const [draft, setDraft] = useState<string>();
  const text = draft ?? saved;

  async function save(value: string) {
    if (!symbol) return;
    await update(current => {
      const notes = { ...current.notes };
      if (value) notes[symbol] = value;
      else delete notes[symbol];
      return { ...current, notes };
    });
    setDraft(current => current === draft ? undefined : current);
  }

  return <>
    <div className="market-tools">
      <button type="button" onClick={onAll}>Todas</button>
      <button type="button" title="Reverter alterações" aria-label="Reverter alterações"
        disabled={text === saved} onClick={() => setDraft(undefined)}>↺</button>
      <button type="button" disabled={!symbol || !text.trim() || text === saved} onClick={() => void save(text.trim())}>Salvar</button>
      <button type="button" disabled={!saved} onClick={() => void save('')}>Excluir</button>
    </div>
    <textarea aria-label="Anotações deste ativo" placeholder="Anotações deste ativo…" value={text}
      maxLength={5000} disabled={!symbol} onChange={event => setDraft(event.target.value)} />
    <footer>{symbol ?? 'Selecione um ativo na Watchlist.'}</footer>
  </>;
}
