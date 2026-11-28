import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import {
  DEFAULT_WATCH_COLUMNS, MAX_WATCH_COLUMN_WIDTH, MIN_WATCH_COLUMN_WIDTH, WATCH_COLUMN_IDS, WATCH_COLUMNS, marketStock, moveWatchItem,
} from './marketData.ts';
import type { Stock, WatchColumnId, WatchList } from './marketData.ts';
import type { UpdateMarket } from './MarketPanels.tsx';
import { useWatchDrag } from './watchDrag.ts';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero' });
const columnWidth = (width: number) => Math.min(MAX_WATCH_COLUMN_WIDTH, Math.max(MIN_WATCH_COLUMN_WIDTH, Math.round(width)));

export function WatchlistTable({ list, symbols, selected, selectSymbol, update, rowDragEnabled, emptyMessage }: {
  list: WatchList | undefined;
  symbols: string[];
  selected: string | null;
  selectSymbol: (symbol: string) => void;
  update: UpdateMarket;
  rowDragEnabled: boolean;
  emptyMessage: string;
}) {
  const drag = useWatchDrag();
  const [chooseColumn, setChooseColumn] = useState<HTMLButtonElement | null>(null);
  const [preview, setPreview] = useState<{ id: WatchColumnId; width: number } | null>(null);
  const resizing = useRef<{ id: WatchColumnId; x: number; width: number } | null>(null);
  const columns = list?.columns ?? DEFAULT_WATCH_COLUMNS;
  const widthOf = (id: WatchColumnId, saved?: number) => preview?.id === id ? preview.width : saved ?? WATCH_COLUMNS[id];
  const available = WATCH_COLUMN_IDS.filter(id => !columns.some(column => column.id === id));
  const width = columns.reduce((sum, column) => sum + widthOf(column.id, column.width), 28);

  function changeList(change: (current: WatchList) => WatchList) {
    if (list) void update(current => ({ ...current, lists: current.lists.map(item => item.id === list.id ? change(item) : item) }));
  }

  function setWidth(id: WatchColumnId, width: number) {
    changeList(item => ({ ...item, columns: (item.columns ?? DEFAULT_WATCH_COLUMNS).map(column =>
      column.id === id ? { ...column, width } : column) }));
  }

  function startResize(event: PointerEvent<HTMLButtonElement>, id: WatchColumnId, width: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizing.current = { id, x: event.clientX, width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleResize(event: PointerEvent<HTMLButtonElement>, phase: 'move' | 'save' | 'cancel') {
    const start = resizing.current;
    if (!start) return;
    const width = columnWidth(start.width + event.clientX - start.x);
    if (phase === 'move') { setPreview({ id: start.id, width }); return; }
    resizing.current = null;
    setPreview(null);
    if (phase === 'save' && width !== start.width) setWidth(start.id, width);
  }

  return <div className="market-watch-table">
    <table aria-label="Ativos da Watchlist" style={{ width, minWidth: width }}>
      <colgroup>{columns.map(column => <col key={column.id} style={{ width: widthOf(column.id, column.width) }} />)}
        <col style={{ width: 28 }} />
      </colgroup>
      <thead><tr>{columns.map(({ id, width: saved }) =>
        <th key={id} scope="col" data-column={id}
          {...drag.drop(`column:${id}`, source => source.kind === 'column' && source.id !== id, (source, side) =>
            changeList(item => ({ ...item, columns: moveWatchItem(item.columns ?? DEFAULT_WATCH_COLUMNS, value => value.id,
              source.id, id, side === 'before' ? 'before' : 'after') })), 'horizontal')}>
          <span className="market-column-label" title={id} {...(list ? drag.drag('column', id) : {})}>{id}</span>
          {list && <button className="market-column-resize" type="button" aria-label={`Redimensionar coluna ${id}`}
            title={`Redimensionar coluna ${id}`} onPointerDown={event => startResize(event, id, widthOf(id, saved))}
            onPointerMove={event => handleResize(event, 'move')} onPointerUp={event => handleResize(event, 'save')}
            onPointerCancel={event => handleResize(event, 'cancel')} onLostPointerCapture={event => handleResize(event, 'cancel')}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              setWidth(id, columnWidth(widthOf(id, saved) + (event.key === 'ArrowRight' ? 8 : -8)));
            }} />}
        </th>)}
        <th className="market-column-add" scope="col">
          <button type="button" className="market-compact-button" aria-label="Adicionar coluna" title="Adicionar coluna"
            aria-haspopup="menu" aria-expanded={chooseColumn !== null} disabled={!list || !available.length}
            onClick={event => setChooseColumn(chooseColumn ? null : event.currentTarget)}>+</button>
        </th>
      </tr></thead>
      <tbody>{symbols.map(symbol => {
        const stock = marketStock(symbol);
        const rowDrag = rowDragEnabled && list;
        return <tr key={symbol} className="market-stock-row" data-selected={selected === symbol || undefined} onClick={() => selectSymbol(symbol)}
          {...(rowDrag ? drag.drag('symbol', symbol) : {})}
          {...(rowDrag ? drag.drop(`symbol:${symbol}`, source => source.kind === 'symbol' && source.id !== symbol, (source, side) =>
            changeList(item => ({ ...item, symbols: moveWatchItem(item.symbols, value => value, source.id, symbol,
              side === 'before' ? 'before' : 'after') }))) : {})}>
          {columns.map(({ id }) => id === 'Ticker' ? <th key={id} scope="row" data-column={id}>
            <button type="button" aria-pressed={selected === symbol} onClick={event => { event.stopPropagation(); selectSymbol(symbol); }}>{symbol}</button>
          </th> : <td key={id} data-column={id}><StockValue id={id} stock={stock} /></td>)}
          <td />
        </tr>;
      })}</tbody>
    </table>
    {!symbols.length && <p className="market-table-empty">{emptyMessage}</p>}
    {chooseColumn && <ActionMenu anchor={chooseColumn} alignEnd label="Adicionar coluna" onClose={() => setChooseColumn(null)}>
      {available.map(id => <button key={id} type="button" role="menuitem" tabIndex={-1} onClick={() => {
        changeList(item => {
          const columns = item.columns ?? DEFAULT_WATCH_COLUMNS;
          return columns.some(column => column.id === id) ? item : { ...item, columns: [...columns, { id }] };
        });
        setChooseColumn(null);
      }}>{id}</button>)}
    </ActionMenu>}
  </div>;
}

function StockValue({ id, stock }: { id: Exclude<WatchColumnId, 'Ticker'>; stock?: Stock }) {
  if (!stock) return '—';
  if (id === '%D' || id === '%WTD') {
    const value = id === '%D' ? stock.daily : stock.weekly;
    return <span data-change={value < 0 ? 'negative' : 'positive'}>{percent.format(value / 100)}</span>;
  }
  if (id === 'RS Stocks 1D' || id === 'RS Composite 1D' || id === 'RS EPS 1D') {
    const value = stock.rating + (id === 'RS Composite 1D' ? -8 : id === 'RS EPS 1D' ? 6 : 0);
    return <span className="market-score" data-score={value >= 70 ? 'high' : value < 50 ? 'low' : 'mid'}>{value}</span>;
  }
  const values = {
    Theme: stock.theme, 'Barras 1D': '1', 'Barras 1W': '2', 'ADR vs LOD': '0,94×', ATR21E: '1,12×', ATR50S: '1,06×',
    EPS: '2,70', 'Dividend Yield': '1,50%', 'Market Cap': '12,4 B',
  };
  return values[id];
}
