import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import type { AssetMenuRequest } from './AssetContextMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { BulkActions, SelectItem, useMultiSelect } from '../MultiSelect.tsx';
import { ActionMenu, MoreActionsButton, contextMenuHandlers } from '../ActionMenu.tsx';
import {
  COMPANY_GROUP_COLUMNS, MAX_COLUMN_TEMPLATES, WATCH_FLAGS, setWatchFlag, watchColumnValue, watchValue, watchFormulaValue, sortWatchSymbols, DEFAULT_WATCH_COLUMNS, MAX_WATCH_COLUMN_WIDTH, MIN_WATCH_COLUMN_WIDTH, WATCH_COLUMN_IDS, WATCH_COLUMNS, moveWatchItem, isNumericWatchColumn, watchColumnField,
} from './marketData.ts';
import type { ColumnTemplate, CompanyGroupColumn, MarketData, WatchColumn, WatchColumnId, WatchList, WatchSort, UpdateMarket } from './marketData.ts';
import { prepareSymbol } from '../chart/symbolPrefetch.ts';
import { useWatchDrag } from './watchDrag.ts';
import { useRowWindow } from './useRowWindow.ts';
import { filterMetricGroups, MetricGroup } from './MetricGroups.tsx';
import { MetricCatalogPicker } from '../metrics/MetricCatalogPicker.tsx';
import { metricSections, panelFields } from '../metrics/metricSections.ts';
import { PickerHeader } from './PickerHeader.tsx';
import { normalizeSearch } from './SearchField.tsx';
import { FlagIcon, FlagPalette, PinIcon } from './MarketFlags.tsx';
import { compileWatchFormula } from './watchFormula.ts';
import { WatchlistScrollbar } from './WatchlistScrollbar.tsx';
import { WatchlistColumnTemplates } from './WatchlistColumnTemplates.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';
import { validWatchColorRules, WATCH_COLOR_CONDITIONS, WATCH_COLOR_RULE_LIMIT, watchComparisonMatches, watchRuleColor } from './watchColumnColors.ts';
import type { WatchColorRule, WatchComparison } from './watchColumnColors.ts';

type ColumnAppearance = Pick<WatchColumn, 'label' | 'coloredText' | 'coloredBackground' | 'textRules' | 'backgroundRules' | 'showBoolean' | 'formula' | 'booleanFormula' | 'booleanComparison' | 'formulaMode'>;
type ColumnMenu = { mode: 'sort' | 'edit'; id: WatchColumnId; anchor: HTMLButtonElement; point?: { x: number; y: number } };
const columnGroups = [{ name: 'Asset', fields: WATCH_COLUMN_IDS }];
const defaultColumnLabel = watchColumnField;

function valueCell(column: WatchColumn, value: string | number | undefined, extra?: ReactNode,
  openGroup?: (column: CompanyGroupColumn, label: string) => void) {
  const { id } = column;
  const tone = typeof value === 'number' ? value < 0 ? 'negative' : value > 0 ? 'positive' : 'neutral' : undefined;
  const textColor = typeof value === 'number' && coloredText(column) ? cellColor(column.textRules, value) : undefined;
  const colorBackground = typeof value === 'number' && coloredBackground(column);
  const background = colorBackground && column.backgroundRules?.length ? watchRuleColor(column.backgroundRules, value) : undefined;
  const fill = colorBackground && (Boolean(background) || !column.backgroundRules?.length && value !== 0);
  return <td key={id} data-column={id} data-divider={column.divider} data-tone={tone}
    data-colored-background={fill || undefined}
    style={background ? { '--background-rule-color': background } as CSSProperties : undefined}>
    {openGroup && COMPANY_GROUP_COLUMNS.has(id) && typeof value === 'string' && value.trim()
      ? <button className="market-group-link" type="button" onClick={event => { event.stopPropagation(); openGroup(id as CompanyGroupColumn, value); }}>{value}</button>
      : <StockValue value={value} color={textColor} />}
    {extra}
  </td>;
}

// Scrolling shifts the window, but most rows remain mounted. Reuse their
// non-interactive cells while the exact market snapshot and columns are unchanged.
const ValueCells = memo(function ValueCells({ columns, symbol, data, historical }: {
  columns: WatchColumn[]; symbol: string; data: MarketData; historical: boolean;
}) {
  return columns.map(column => valueCell(column,
    historical && isNumericWatchColumn(column.id) ? undefined : watchColumnValue(data, column, symbol)));
});
const columnWidth = (width: number) => Math.min(MAX_WATCH_COLUMN_WIDTH, Math.max(MIN_WATCH_COLUMN_WIDTH, Math.round(width)));

export function WatchlistTable({ list, data, symbols, flags, pinned, historical, selected, selectSymbol, update, rowDragEnabled, emptyMessage, openGroup, apply, showCompare, onCompare, readOnly = false }: {
  list: WatchList | undefined;
  data: MarketData;
  symbols: string[];
  pinned: ReadonlySet<string>;
  flags: MarketData['flags'];
  historical: boolean;
  selected: string | null;
  selectSymbol: (symbol: string) => void;
  update: UpdateMarket;
  rowDragEnabled: boolean;
  apply: ApplyAction;
  emptyMessage: string;
  readOnly?: boolean;
  showCompare: boolean;
  onCompare: () => void;
  openGroup?: (column: CompanyGroupColumn, label: string) => void;
}) {
  const assets = useMultiSelect();
  const columnSelection = useMultiSelect();
  const [openedAssets, setOpenedAssets] = useState<string[]>([]);
  const [columnOptions, setColumnOptions] = useState<HTMLButtonElement>();
  const [assetMenu, setAssetMenu] = useState<AssetMenuRequest>();
  const compared = new Set(data.comparisonSymbols);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useWatchDrag();
  const [focused, setFocused] = useState<string>();
  const focusedRow = focused === undefined ? -1 : symbols.indexOf(focused);
  // The neighbors of the focused row too, so Tab goes on to the next asset even after scrolling away.
  const rows = useRowWindow(viewport, symbols.length, '.market-stock-row', [
    ...(drag.source?.kind === 'symbol' ? [symbols.indexOf(drag.source.id)] : []),
    ...(focusedRow < 0 ? [] : [focusedRow - 1, focusedRow, focusedRow + 1]),
  ]);
  const [columnMenu, setColumnMenu] = useState<ColumnMenu | null>(null);
  const [editing, setEditing] = useState<Pick<ColumnMenu, 'id' | 'anchor'> | null>(null);
  const [flagMenu, setFlagMenu] = useState<{ symbol: string; anchor: HTMLButtonElement } | null>(null);
  const [columnQuery, setColumnQuery] = useState('');
  const [closedColumnGroups, setClosedColumnGroups] = useState<string[]>([...metricSections]);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [chooseColumn, setChooseColumn] = useState<HTMLButtonElement | null>(null);
  // Counts the openings of the column chooser: a late save does not close a newer one.
  const chooserOpening = useRef(0);
  const [preview, setPreview] = useState<{ id: WatchColumnId; width: number } | null>(null);
  const [resizeViewportEnd, setResizeViewportEnd] = useState(0);
  const resizing = useRef<{ id: WatchColumnId; pointerId: number; x: number; width: number; scale: number; scrollLeft: number } | null>(null);
  const canEdit = Boolean(list) && !readOnly;
  const columns = list?.columns ?? DEFAULT_WATCH_COLUMNS;
  const tail = useMemo(() => {
    const start = 1 + columns.findLastIndex(column => column.showBoolean ||
      column.id === 'Ticker' || column.id === 'Sector' || column.id === 'Theme');
    return columns.length - start >= 12 ? columns.slice(start) : [];
  }, [columns]);
  const widthOf = (id: WatchColumnId, saved?: number) => preview?.id === id ? preview.width : saved ?? WATCH_COLUMNS[watchColumnField(id)];
  const selectedAssets = [...assets.ids];
  const assetDestinations = data.lists.filter(item => item.id !== list?.id && !item.flag && !item.screen).map(item => ({
    id: item.id, label: item.name,
  }));
  function updateSelectedAssets(mode: 'copy' | 'move' | 'delete', destination?: string | null) {
    void update(current => {
      const target = current.lists.find(item => item.id === destination);
      const source = current.lists.find(item => item.id === list?.id);
      if (mode !== 'delete' && (!target || target.flag || target.screen || target === source)) return current;
      if (mode !== 'copy' && (!rowDragEnabled || !source || source.flag || source.screen)) return current;
      const picked = new Set(mode === 'copy' ? selectedAssets : selectedAssets.filter(symbol => source?.symbols.includes(symbol)));
      return { ...current, lists: current.lists.map(item => {
        if (item === source && mode !== 'copy') return { ...item, symbols: item.symbols.filter(symbol => !picked.has(symbol)) };
        if (item === target) return { ...item, symbols: [...new Set([...item.symbols, ...picked])] };
        return item;
      }) };
    });
    assets.exit();
  }
  const available = WATCH_COLUMN_IDS.filter(id => !columns.some(column => column.id === id) &&
    (id === 'Ticker' || Object.keys(data.companies ?? {}).some(symbol => watchValue(id, symbol, data) !== undefined)));
  const columnSearch = normalizeSearch(columnQuery);
  const templates = (data.columnTemplates ?? []).filter(template => normalizeSearch(template.name).includes(columnSearch));
  const columnResults = filterMetricGroups(columnGroups, (id, group) =>
    available.includes(id) && normalizeSearch(group + ' ' + defaultColumnLabel(id)).includes(columnSearch));
  const savedFields = Object.keys(data.customWatchMetrics ?? {}).filter(field =>
    normalizeSearch('Saved metrics ' + field).includes(columnSearch));
  const savedKey = (name: string) => 'saved:' + name;
  function columnKey(column: WatchColumn) {
    if (column.id === 'Ticker') return 'LAB_0';
    if (!column.formula) return column.metricKey;
    const key = column.formula.trim().toUpperCase();
    return Object.hasOwn(data.customWatchMetrics ?? {}, key) ? savedKey(key) : key;
  }

  function addColumns(keys: Iterable<string>) {
    const additions: WatchColumn[] = [];
    for (const key of keys) {
      if (key === 'LAB_0' || key === 'Ticker') {
        additions.push({ id: 'Ticker' });
        continue;
      }
      if (key.startsWith('saved:')) {
        const name = key.slice(6);
        if (Object.hasOwn(data.customWatchMetrics ?? {}, name)) additions.push({
          id: `custom:Formula:${crypto.randomUUID()}`, formula: name, label: name,
          width: Math.min(240, Math.max(WATCH_COLUMNS.Formula, name.length * 7 + 20)),
        });
        continue;
      }
      const field = panelFields.get(key);
      if (field) additions.push({
        id: `custom:Formula:${crypto.randomUUID()}`, metricKey: key, label: field.label,
        width: Math.min(240, Math.max(WATCH_COLUMNS.Formula, field.label.length * 7 + 20)),
      });
    }
    void closeChooserWhenSaved(changeList(item => {
      const saved = [...(item.columns ?? DEFAULT_WATCH_COLUMNS)];
      const existing = new Set(saved.map(columnKey));
      for (const column of additions) {
        const key = columnKey(column);
        if (!key || existing.has(key)) continue;
        saved.push(column);
        existing.add(key);
      }
      return { ...item, columns: saved };
    }));
  }

  /** A refused or failed save leaves the chooser and its selection as they are. */
  async function closeChooserWhenSaved(saving: Promise<boolean>) {
    const opening = chooserOpening.current;
    try {
      if (!await saving) return;
    } catch (error) {
      console.error('Could not save the watchlist columns.', error);
      return;
    }
    if (opening !== chooserOpening.current) return;
    columnSelection.exit();
    setChooseColumn(null);
  }
  const flagIndex = Math.max(0, columns.findIndex(column => column.id === 'Ticker'));
  const slots = [...columns.slice(0, flagIndex), { id: 'Flag' } as const, ...columns.slice(flagIndex)];
  const leading = tail.length ? slots.slice(0, slots.length - tail.length) : slots;
  const flagWidth = 32;
  const actionsWidth = 28;
  const compareWidth = 24;
  const width = columns.reduce((sum, column) => sum + widthOf(column.id, column.width), flagWidth + actionsWidth + (showCompare ? compareWidth : 0));
  const sort = list?.sort;
  const activeSort = readOnly || historical && sort && isNumericWatchColumn(sort.id) ? undefined : sort;
  const menuColumn = columns.find(column => column.id === columnMenu?.id);
  const editedColumn = columns.find(column => column.id === editing?.id);

  function toggleComparison(ticker: string) {
    void update(current => {
      const saved = current.comparisonSymbols ?? [];
      return {
        ...current,
        symbol: current.symbol ?? ticker,
        comparisonSymbols: saved.includes(ticker) ? saved.filter(item => item !== ticker) : [...saved, ticker],
      };
    });
  }

  function changeColumn(id: WatchColumnId, change: (column: WatchColumn) => WatchColumn) {
    changeList(item => ({ ...item, columns: (item.columns ?? DEFAULT_WATCH_COLUMNS).map(column => column.id === id ? change(column) : column) }));
  }

  function setSort(id: WatchColumnId, direction: WatchSort['direction']) {
    changeList(item => ({ ...item, sort: { id, direction } }));
  }

  function toggleNumericSort(id: WatchColumnId) {
    if (historical) return;
    changeList(item => {
      const { sort } = item;
      if (sort?.id !== id) {
        const previous = sort && { id: sort.id, direction: sort.direction };
        return { ...item, sort: { id, direction: 'ascending', previous } };
      }
      if (sort.direction === 'ascending') return { ...item, sort: { ...sort, direction: 'descending' } };
      const previous = sort.previous;
      return { ...item, sort: previous && (item.columns ?? DEFAULT_WATCH_COLUMNS).some(column => column.id === previous.id)
        ? previous : undefined };
    });
  }

  function changeList(change: (current: WatchList) => WatchList) {
    if (!list) return Promise.resolve(false);
    return update(current => ({ ...current, lists: current.lists.map(item => item.id === list.id ? change(item) : item) }));
  }

  function duplicateEditedColumn(sourceId: WatchColumnId, appearance: ColumnAppearance) {
    const id = `custom:${appearance.formula ? 'Formula' : watchColumnField(sourceId)}:${crypto.randomUUID()}` as const;
    changeList(item => {
      const columns = [...(item.columns ?? DEFAULT_WATCH_COLUMNS)];
      const index = columns.findIndex(column => column.id === sourceId);
      if (index < 0) return item;
      const name = appearance.label ?? defaultColumnLabel(sourceId);
      const used = new Set(columns.map(column => (column.label ?? defaultColumnLabel(column.id)).toLowerCase()));
      let label = name;
      for (let count = 2; used.has(label.toLowerCase()); count++) {
        const suffix = ` (${count})`;
        label = name.slice(0, 80 - suffix.length) + suffix;
      }
      columns.splice(index + 1, 0, { ...columns[index], ...appearance, id, label });
      return { ...item, columns };
    });
  }

  function applyTemplate(template: ColumnTemplate) {
    void closeChooserWhenSaved(changeList(item => ({ ...item, columns: template.columns.map(column => ({ ...column,
      booleanValues: item.columns?.find(previous => previous.id === column.id)?.booleanValues,
    })), sort: template.columns.some(column => column.id === item.sort?.id) ? item.sort : undefined })));
  }

  function setWidth(id: WatchColumnId, width: number) {
    return changeList(item => ({ ...item, columns: (item.columns ?? DEFAULT_WATCH_COLUMNS).map(column =>
      column.id === id ? { ...column, width } : column) }));
  }

  function startResize(event: PointerEvent<HTMLButtonElement>, id: WatchColumnId, width: number) {
    if (event.button !== 0 || resizing.current) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const scale = handle.getBoundingClientRect().width / handle.offsetWidth;
    const view = viewport.current;
    const scrollLeft = view?.scrollLeft ?? 0;
    setResizeViewportEnd(view && scrollLeft > 0 ? Math.ceil(scrollLeft + view.clientWidth) : 0);
    resizing.current = {
      id, pointerId: event.pointerId, x: event.clientX, width, scrollLeft,
      scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    };
    handle.setPointerCapture(event.pointerId);
  }

  function handleResize(event: PointerEvent<HTMLButtonElement>, phase: 'move' | 'save' | 'cancel') {
    const start = resizing.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const scrollDelta = (viewport.current?.scrollLeft ?? start.scrollLeft) - start.scrollLeft;
    const width = columnWidth(start.width + (event.clientX - start.x) / start.scale + scrollDelta);
    const next = { id: start.id, width };
    if (phase === 'move') { setPreview(next); return; }
    resizing.current = null;
    if (phase !== 'save' || width === start.width) {
      setPreview(null);
      return;
    }
    setPreview(next);
    void setWidth(start.id, width).finally(() => setPreview(current => current === next ? null : current));
  }

  // The up and down arrows choose the previous and the next ticker while the list has the focus; a click on a row gives it.
  const body = useRef<HTMLTableSectionElement>(null);
  // The row the focus goes to once it is mounted.
  const focusNext = useRef<string>(undefined);
  // Tickers chosen and not shown yet, oldest first: a held key goes on from the newest. One chosen elsewhere drops them.
  const requested = useRef<string[]>([]);
  useEffect(() => {
    const shown = requested.current.indexOf(selected ?? '');
    requested.current = shown < 0 ? [] : requested.current.slice(shown + 1);
  }, [selected]);
  function stepAsset(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const inRow = !!body.current?.contains(target);
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      assets.active || target !== event.currentTarget && !inRow || target.matches('select, input')) return;
    event.preventDefault();
    const index = symbols.indexOf(requested.current.at(-1) ?? selected ?? '');
    const next = index < 0 ? 0 : index + (event.key === 'ArrowDown' ? 1 : -1);
    if (!symbols[next]) return;
    requested.current.push(symbols[next]);
    selectSymbol(symbols[next]);
    const row = mountedRow(symbols[next]);
    if (row) row.scrollIntoView?.({ block: 'nearest' });
    else if (rows && body.current) {
      // A long list only mounts the rows near the visible part: scroll to where this one will be, below the fixed header.
      const view = event.currentTarget, head = body.current.offsetTop, top = next * rows.rowHeight;
      if (top < view.scrollTop) view.scrollTop = top;
      else if (head + top + rows.rowHeight > view.scrollTop + view.clientHeight) view.scrollTop = head + top + rows.rowHeight - view.clientHeight;
    }
    if (!inRow) return;
    if (row) focusRow(row);
    else { focusNext.current = symbols[next]; setFocused(symbols[next]); }
  }
  const mountedRow = (symbol: string) => [...body.current?.rows ?? []].find(row => row.dataset.symbol === symbol);
  const focusRow = (row: HTMLTableRowElement) => row.querySelector<HTMLButtonElement>('[scope="row"] button')?.focus({ preventScroll: true });
  useLayoutEffect(() => {
    const row = focusNext.current && mountedRow(focusNext.current);
    if (!row) return;
    focusNext.current = undefined;
    focusRow(row);
  });

  return <>
    {assets.active && <BulkActions count={selectedAssets.length} onExit={assets.exit} share={selectedAssets.join(', ')} actions={[
      { label: 'Open', run: () => { setOpenedAssets(selectedAssets); if (selectedAssets[0]) selectSymbol(selectedAssets[0]); assets.exit(); } },
      { label: 'Copy to', destinations: assetDestinations, run: id => updateSelectedAssets('copy', id) },
      ...(rowDragEnabled ? [
        { label: 'Move to', destinations: assetDestinations, run: (id?: string | null) => updateSelectedAssets('move', id) },
        { label: 'Delete', confirm: true, run: () => updateSelectedAssets('delete') },
      ] : []),
    ]} />}
    {openedAssets.length > 1 && <div className="multi-select-tools" role="group" aria-label="Open assets">
      {openedAssets.map(symbol => <button key={symbol} type="button" aria-pressed={symbol === selected} onClick={() => selectSymbol(symbol)}>{symbol}</button>)}
      <button type="button" onClick={() => setOpenedAssets([])}>Close tabs</button>
    </div>}
    <div ref={viewport} className="market-watch-table" data-watch-drag={drag.source ? true : undefined} tabIndex={-1} onKeyDown={stepAsset}
      onScroll={event => {
        if (resizing.current || resizeViewportEnd === 0) return;
        const { scrollLeft, clientWidth } = event.currentTarget;
        // Give back the trailing space as the user scrolls toward the actual columns.
        const end = scrollLeft > 0 ? Math.ceil(scrollLeft + clientWidth) : 0;
        if (end < resizeViewportEnd) setResizeViewportEnd(end);
      }}>
    <table aria-label="Watchlist assets" aria-rowcount={rows && symbols.length + 1} style={{ width, minWidth: width }}>
      <colgroup>{showCompare && <col style={{ width: compareWidth }} />}{slots.map(column => <col key={column.id} style={{ width: column.id === 'Flag' ? flagWidth : widthOf(column.id, column.width) }} />)}
        <col style={{ width: actionsWidth }} />
      </colgroup>
      <thead><tr>{showCompare && <th className="market-compare-cell" scope="col" aria-label="Compare assets" />}{slots.map(column => {
        if (column.id === 'Flag') return <th key="flag" scope="col" aria-label="Pin and flag" />;
        const { id, width: saved, label } = column;
        const numeric = isNumericWatchColumn(id);
        const sortDirection = activeSort?.id === id ? activeSort.direction : undefined;
        return <th key={id} scope="col" data-column={id} data-divider={column.divider} aria-sort={sortDirection === 'alphabetical' ? 'ascending' : sortDirection}
          onContextMenu={event => {
            const anchor = event.currentTarget.querySelector<HTMLButtonElement>('.market-column-label');
            if (!canEdit || !anchor) return;
            event.preventDefault();
            setEditing(null);
            setColumnMenu({ mode: 'edit', id, anchor, point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined });
          }}
          {...drag.drop(`column:${id}`, source => canEdit && source.kind === 'column' && source.id !== id, (source, side) =>
            changeList(item => ({ ...item, columns: moveWatchItem(item.columns ?? DEFAULT_WATCH_COLUMNS, value => value.id,
              source.id, id, side === 'before' ? 'before' : 'after') })), 'horizontal')}>
          <button type="button" className="market-column-label" title={label ?? defaultColumnLabel(id)} disabled={!canEdit} aria-haspopup={numeric ? undefined : 'menu'}
            aria-expanded={numeric ? undefined : columnMenu?.id === id} {...(canEdit ? drag.drag('column', id) : {})}
            onKeyDown={canEdit ? contextMenuHandlers(({ anchor }) => {
              setEditing(null);
              setColumnMenu({ mode: 'edit', id, anchor });
            }).onKeyDown : undefined}
            onClick={event => {
              setEditing(null);
              if (numeric) {
                setColumnMenu(null);
                toggleNumericSort(id);
              } else setColumnMenu(columnMenu?.id === id && columnMenu.mode === 'sort' ? null :
                { mode: 'sort', id, anchor: event.currentTarget });
            }}>
            {label ?? defaultColumnLabel(id)}{sortDirection && !(id === 'Ticker' && sortDirection === 'alphabetical') && <span className="market-column-sort-mark" data-descending={sortDirection === 'descending' || undefined} aria-hidden="true" />}
          </button>
          {canEdit && <button className="market-column-resize" type="button" aria-label={`Resize column ${label ?? defaultColumnLabel(id)}`}
            title={`Resize column ${label ?? defaultColumnLabel(id)}`} onPointerDown={event => startResize(event, id, widthOf(id, saved))}
            onPointerMove={event => handleResize(event, 'move')} onPointerUp={event => handleResize(event, 'save')}
            onPointerCancel={event => handleResize(event, 'cancel')} onLostPointerCapture={event => handleResize(event, 'cancel')}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              setWidth(id, columnWidth(widthOf(id, saved) + (event.key === 'ArrowRight' ? 8 : -8)));
            }} />}
        </th>;
      })}
        <th className="market-column-add" scope="col">
          <button type="button" className="market-compact-button market-plus" aria-label="Add column" title="Add column"
            aria-haspopup="menu" aria-expanded={chooseColumn !== null} disabled={!canEdit}
            onClick={event => { chooserOpening.current++; setColumnQuery(''); setCreatingTemplate(false); columnSelection.exit(); setColumnOptions(undefined); setChooseColumn(chooseColumn ? null : event.currentTarget); }}>+</button>
        </th>
      </tr></thead>
      <tbody ref={body} onFocus={rows && (event => setFocused(event.target.closest<HTMLElement>('.market-stock-row')?.dataset.symbol))}
        onBlur={rows && (event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined); })}>{(rows?.rows ?? symbols.map((_, index) => ({ index, skipped: 0 }))).map(({ index, skipped }) => {
        const symbol = symbols[index];
        const rowDrag = !assets.active && rowDragEnabled && list;
        return <Fragment key={symbol}>
        {rows && skipped > 0 && <tr className="market-stock-spacer" aria-hidden="true" style={{ height: skipped * rows.rowHeight }} />}
        <tr className="market-stock-row" data-symbol={symbol} aria-rowindex={rows && index + 2} data-selected={selected === symbol || undefined}
          onPointerDown={event => { if (event.button === 0 && !assets.active) prepareSymbol(symbol, selected); }}
          onClick={() => assets.active ? assets.toggle(symbol) : selectSymbol(symbol)} onContextMenu={event => {
          const anchor = event.currentTarget.querySelector<HTMLButtonElement>('[scope="row"] button') ?? event.currentTarget;
          event.preventDefault();
          setAssetMenu({ id: crypto.randomUUID(), symbol, anchor, point: { x: event.clientX, y: event.clientY } });
        }}
          {...(rowDrag ? drag.drag('symbol', symbol) : {})}
          {...(rowDrag ? drag.drop(`symbol:${symbol}`, source => source.kind === 'symbol' && source.id !== symbol, (source, side) =>
            changeList(item => ({ ...item, sort: undefined, symbols: moveWatchItem(sortWatchSymbols(item.symbols, item.sort, (id, ticker) => watchColumnValue(data, columns.find(column => column.id === id) ?? { id }, ticker)), value => value, source.id, symbol,
              side === 'before' ? 'before' : 'after') }))) : {})}>
          {showCompare && <td className="market-compare-cell">
            <input type="checkbox" aria-label={'Compare ' + symbol} checked={compared.has(symbol)}
              disabled={selected === symbol && !compared.has(symbol)} onClick={event => event.stopPropagation()}
              onChange={() => toggleComparison(symbol)} />
          </td>}
          {leading.map(column => {
            const { id } = column;
            if (id === 'Flag') return <td key="flag" className="market-flag-cell">{assets.active
              ? <span onClick={event => event.stopPropagation()}><SelectItem label={symbol} checked={assets.ids.has(symbol)} onChange={() => assets.toggle(symbol)} /></span>
              : <div className="market-watch-row-actions">
              <button type="button" className="pin-button" aria-label={`Pin ${symbol}`} aria-pressed={pinned.has(symbol)} onClick={event => {
                event.stopPropagation();
                void update(current => {
                  const saved = current.pinnedWatchSymbols ?? [];
                  return { ...current, pinnedWatchSymbols: saved.includes(symbol) ? saved.filter(id => id !== symbol) : [...saved, symbol] };
                });
              }}><PinIcon /></button><button type="button"
              className="market-flag-button" disabled={historical} data-flag={flags?.[symbol]} aria-haspopup="menu" aria-expanded={flagMenu?.symbol === symbol}
              aria-label={`Flag ${symbol}${flags?.[symbol] ? `, ${WATCH_FLAGS[flags[symbol]].label}` : ''}`}
              onClick={event => { event.stopPropagation(); setFlagMenu(flagMenu?.symbol === symbol ? null : { symbol, anchor: event.currentTarget }); }}>
              <FlagIcon />
            </button></div>}</td>;
            const value = historical && isNumericWatchColumn(id) ? undefined : watchColumnValue(data, column, symbol);
            const rule = !historical && column.showBoolean && (column.booleanComparison ?? column.booleanFormula);
            const outcome = typeof rule === 'string' ? watchFormulaValue(data, symbol, rule) :
              rule && typeof value === 'number' && Number.isFinite(value) ? watchComparisonMatches(rule, value) : undefined;
            const booleanField = rule ? <strong className="market-boolean-mark" data-pass={typeof outcome === 'boolean' ? outcome : undefined}
              aria-label={outcome === true ? 'Passed' : outcome === false ? 'Failed' : 'No data'}>{outcome === true ? '✓' : outcome === false ? '✕' : '—'}</strong>
              : !historical && rowDragEnabled && column.showBoolean && <select className="market-column-boolean" draggable={false}
              aria-label={`${column.label ?? defaultColumnLabel(id)}: true/false for ${symbol}`}
              value={column.booleanValues?.[symbol] === undefined ? '' : String(column.booleanValues[symbol])}
              onClick={event => event.stopPropagation()} onChange={event => {
                const value = event.target.value;
                changeColumn(id, current => {
                  const values = { ...current.booleanValues };
                  if (value === '') delete values[symbol];
                  else values[symbol] = value === 'true';
                  return { ...current, booleanValues: values };
                });
              }}>
              <option value="">—</option><option value="true">true</option><option value="false">false</option>
            </select>;
            return id === 'Ticker' ? <th key={id} scope="row" data-column={id} data-divider={column.divider}>
              <button type="button" aria-pressed={selected === symbol} onClick={event => { event.stopPropagation(); if (assets.active) assets.toggle(symbol); else selectSymbol(symbol); }}>{symbol}</button>
              {booleanField}
            </th> : valueCell(column, value, booleanField, openGroup);
          })}
          {tail.length > 0 && <ValueCells columns={tail} symbol={symbol} data={data} historical={historical} />}
          <td className="market-stock-actions">
            {!assets.active && <MoreActionsButton label={'Options for ' + symbol} expanded={assetMenu?.symbol === symbol} onClick={event => {
              event.stopPropagation();
              setAssetMenu(assetMenu?.symbol === symbol ? undefined : { id: crypto.randomUUID(), symbol, anchor: event.currentTarget });
            }} />}
          </td>
        </tr>
        </Fragment>;
      })}{rows && rows.after > 0 && <tr className="market-stock-spacer" aria-hidden="true" style={{ height: rows.after * rows.rowHeight }} />}</tbody>
    </table>
    {/* Keep the scroll origin fixed even if the table shrinks at the right edge. */}
    {resizeViewportEnd > width && <div aria-hidden="true" style={{ width: resizeViewportEnd, height: 0 }} />}
    {assetMenu && <AssetContextMenu key={assetMenu.id} request={assetMenu} data={data} list={list} editableSource={rowDragEnabled}
      apply={apply} update={update} selectSymbol={selectSymbol} onClose={() => setAssetMenu(undefined)} onSelect={() => {
        assets.start(assetMenu.symbol); setAssetMenu(undefined);
      }} onCompare={() => {
        if (!selected) selectSymbol(assetMenu.symbol);
        onCompare();
        setAssetMenu(undefined);
      }} />}
    {!symbols.length && <p className="market-table-empty">{emptyMessage}</p>}
    {editing && editedColumn && <ActionMenu anchor={editing.anchor} alignEnd dialog label="Column settings"
      onClose={() => setEditing(null)}>
      <ColumnEditor key={editedColumn.id} column={editedColumn} onClose={() => {
        setEditing(null);
        editing.anchor.focus({ preventScroll: true });
      }} onSave={appearance => {
        duplicateEditedColumn(editedColumn.id, appearance);
        setEditing(null);
        editing.anchor.focus({ preventScroll: true });
      }} />
    </ActionMenu>}
    {columnMenu?.mode === 'sort' && menuColumn && <ActionMenu key="sort" anchor={columnMenu.anchor} alignEnd
      label="Sort column" onClose={() => setColumnMenu(null)}>
      <button type="button" role="menuitemradio" aria-checked={activeSort?.id === menuColumn.id && activeSort.direction === 'ascending'}
        tabIndex={-1} onClick={() => { setSort(menuColumn.id, 'ascending'); setColumnMenu(null); }}><WatchActionIcon kind="ascending" />Ascending</button>
      <button type="button" role="menuitemradio" aria-checked={activeSort?.id === menuColumn.id && activeSort.direction === 'descending'}
        tabIndex={-1} onClick={() => { setSort(menuColumn.id, 'descending'); setColumnMenu(null); }}><WatchActionIcon kind="descending" />Descending</button>
      <button type="button" role="menuitemradio" aria-checked={activeSort?.id === menuColumn.id && activeSort.direction === 'alphabetical'} tabIndex={-1}
        onClick={() => { setSort(menuColumn.id, 'alphabetical'); setColumnMenu(null); }}><WatchActionIcon kind="alphabetical" />Alphabetical</button>
    </ActionMenu>}
    {columnMenu?.mode === 'edit' && menuColumn && <ActionMenu key="edit" anchor={columnMenu.anchor} point={columnMenu.point} alignEnd
      label="Column options" onClose={() => setColumnMenu(null)}>
      <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setEditing({ id: menuColumn.id, anchor: columnMenu.anchor }); setColumnMenu(null); }}>Edit column</button>
      {(['left', 'right'] as const).map(side => <button key={side} type="button" role="menuitem" tabIndex={-1}
        onClick={() => {
          changeColumn(menuColumn.id, column => ({ ...column, divider: column.divider === side ? undefined : side }));
          setColumnMenu(null);
        }}>{menuColumn.divider === side ? 'Remove' : 'Add'} separator on the {side}</button>)}
      <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" disabled={columns.length === 1} onClick={() => {
        changeList(item => ({ ...item, columns: (item.columns ?? DEFAULT_WATCH_COLUMNS).filter(column => column.id !== menuColumn.id),
          sort: item.sort?.id === menuColumn.id ? undefined : item.sort }));
        setColumnMenu(null);
      }}>Delete column</button>
    </ActionMenu>}
    {flagMenu && <ActionMenu anchor={flagMenu.anchor} alignEnd label="Flag colors" onClose={() => setFlagMenu(null)}>
      <FlagPalette value={flags?.[flagMenu.symbol]} onSelect={flag => {
        void update(current => setWatchFlag(current, flagMenu.symbol, flag));
        setFlagMenu(null);
      }} />
      {flags?.[flagMenu.symbol] && <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => { void update(current => setWatchFlag(current, flagMenu.symbol, undefined)); setFlagMenu(null); }}>Clear color</button>}
    </ActionMenu>}
    {chooseColumn && list && <ActionMenu anchor={chooseColumn} alignEnd label="Add column" maxHeight={280}
      onClose={() => { setChooseColumn(null); setColumnOptions(undefined); columnSelection.exit(); }}
      pinnedHeader={<PickerHeader searchLabel="Search columns" query={columnQuery} onSearch={setColumnQuery}
        optionsLabel="Column selection options" options={columnOptions} openOptions={setColumnOptions} favoriteLabel="Favorite Watchlist templates"
        shortcuts={(columnSearch || columnSelection.active ? [] : templates).filter(template => template.favorite)
          .map(template => ({ name: template.name, open: () => applyTemplate(template) }))}
        actions={columnSearch || columnSelection.active ? [] : [{ name: 'Add template', expanded: creatingTemplate,
          disabled: (data.columnTemplates?.length ?? 0) >= MAX_COLUMN_TEMPLATES,
          open: () => setCreatingTemplate(!creatingTemplate) }]} />}>
      {columnOptions && <ActionMenu anchor={columnOptions} label="Column selection options" onClose={() => setColumnOptions(undefined)}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => { columnSelection.start(); setColumnOptions(undefined); }}>Select</button>
      </ActionMenu>}
      {columnSelection.active && <BulkActions count={columnSelection.ids.size} onExit={columnSelection.exit}
        actions={[{ label: 'Add columns', run: () => addColumns(columnSelection.ids) }]} />}
      {!columnSelection.active && (!columnSearch || templates.length > 0) && <MetricGroup name="Templates" expanded={creatingTemplate || !closedColumnGroups.includes('Templates')} toggle={() => setClosedColumnGroups(current =>
        current.includes('Templates') ? current.filter(group => group !== 'Templates') : [...current, 'Templates'])}>
        <WatchlistColumnTemplates data={data} listId={list.id} templates={templates} creating={!columnSearch && creatingTemplate} closeCreate={() => setCreatingTemplate(false)} update={update} onApply={applyTemplate} />
      </MetricGroup>}
      {columnResults.map(({ name, fields }) => <MetricGroup key={name} name={name}
        expanded={Boolean(columnSearch) || !closedColumnGroups.includes(name)} toggle={() => {
          if (columnSearch) setColumnQuery('');
          else setClosedColumnGroups(current => current.includes(name) ? current.filter(group => group !== name) : [...current, name]);
        }}>
        {fields.map(id => {
          const key = columnKey({ id }) ?? id;
          return <button key={id} type="button" role={columnSelection.active ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={columnSelection.active ? columnSelection.ids.has(key) : undefined} tabIndex={-1}
            onClick={() => columnSelection.active ? columnSelection.toggle(key) : addColumns([key])}>{defaultColumnLabel(id)}</button>;
        })}
      </MetricGroup>)}
      {savedFields.length > 0 && <MetricGroup name="Saved metrics"
        expanded={Boolean(columnSearch) || !closedColumnGroups.includes('Saved metrics')} toggle={() => {
          if (columnSearch) setColumnQuery('');
          else setClosedColumnGroups(current => current.includes('Saved metrics') ?
            current.filter(group => group !== 'Saved metrics') : [...current, 'Saved metrics']);
        }}>
        {savedFields.map(name => {
          const key = savedKey(name);
          return <button key={key} type="button" role={columnSelection.active ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={columnSelection.active ? columnSelection.ids.has(key) : undefined} tabIndex={-1}
            disabled={columns.some(column => columnKey(column) === key)}
            onClick={() => columnSelection.active ? columnSelection.toggle(key) : addColumns([key])}>{name}</button>;
        })}
      </MetricGroup>}
      <MetricCatalogPicker symbol={historical ? null : selected} search={columnSearch} closed={closedColumnGroups}
        toggle={name => {
          if (columnSearch) setColumnQuery('');
          else setClosedColumnGroups(current => current.includes(name) ? current.filter(group => group !== name) : [...current, name]);
        }}
        hasResults={Boolean(savedFields.length || columnResults.length || !columnSelection.active && templates.length)} emptyMessage="No columns found."
        visible={new Set(columns.map(columnKey).filter(key => key !== undefined))} disableAdded
        fundamentals={selected ? data.fundamentals?.[selected] : undefined}
        selected={columnSelection.active ? columnSelection.ids : undefined}
        onChoose={key => columnSelection.active ? columnSelection.toggle(key) : addColumns([key])} />
    </ActionMenu>}
    </div>
    <WatchlistScrollbar viewport={viewport} contentWidth={Math.max(width, resizeViewportEnd)} />
  </>;
}

function ColumnEditor({ column, onSave, onClose }: { column: WatchColumn; onSave: (appearance: ColumnAppearance) => void; onClose: () => void }) {
  const defaultName = defaultColumnLabel(column.id);
  const [name, setName] = useState(column.label ?? defaultName);
  const [text, setText] = useState(coloredText(column));
  const [background, setBackground] = useState(coloredBackground(column));
  const [textRules, setTextRules] = useState(column.textRules ?? []);
  const [backgroundRules, setBackgroundRules] = useState(column.backgroundRules ?? []);
  const [formula, setFormula] = useState(column.formula ?? '');
  const numeric = isNumericWatchColumn(column.id) || Boolean(formula.trim());
  const [showBoolean, setShowBoolean] = useState(column.showBoolean ?? false);
  const [formulaMode, setFormulaMode] = useState(column.formulaMode ?? 'calculation');
  const [booleanFormula, setBooleanFormula] = useState(column.booleanFormula ?? '');
  const [booleanMode, setBooleanMode] = useState(!column.showBoolean && numeric || column.booleanComparison ? 'comparison' :
    column.booleanFormula ? 'formula' : 'manual');
  const [condition, setCondition] = useState<WatchComparison['condition']>(column.booleanComparison?.condition ?? 'gt');
  const [threshold, setThreshold] = useState(String(column.booleanComparison?.threshold ?? 0));
  const ruleMode = booleanMode === 'comparison' && !numeric ? 'manual' : booleanMode;
  const comparing = showBoolean && ruleMode === 'comparison';
  const formulaCheck = showBoolean && ruleMode === 'formula';
  const invalid = (Boolean(formula.trim()) && !compileWatchFormula(formula)) ||
    (formulaCheck && !compileWatchFormula(booleanFormula)) || (comparing && (!threshold.trim() || !Number.isFinite(Number(threshold))));
  const invalidRules = numeric && (text && !validWatchColorRules(textRules) || background && !validWatchColorRules(backgroundRules));
  return <form className="market-popup-editor market-column-editor" aria-label="Edit column" onSubmit={event => {
    event.preventDefault();
    const label = name.trim() === defaultName ? undefined : name.trim() || undefined;
    if (invalid || invalidRules) return;
    const appearance = { label, showBoolean, formula: formula.trim() || undefined, formulaMode,
      booleanFormula: showBoolean ? formulaCheck ? booleanFormula.trim() : undefined : column.booleanFormula,
      booleanComparison: showBoolean ? comparing ? { condition, threshold: Number(threshold) } : undefined : column.booleanComparison };
    const previous = { label: column.label, showBoolean: column.showBoolean ?? false, formula: column.formula?.trim() || undefined,
      formulaMode: column.formulaMode ?? 'calculation', booleanFormula: column.booleanFormula?.trim() || undefined,
      booleanComparison: column.booleanComparison };
    const changed = JSON.stringify(appearance) !== JSON.stringify(previous);
    const nextTextRules = validWatchColorRules(textRules) ? textRules : column.textRules ?? [];
    const nextBackgroundRules = validWatchColorRules(backgroundRules) ? backgroundRules : column.backgroundRules ?? [];
    const colorsChanged = numeric && (text !== coloredText(column) || background !== coloredBackground(column) ||
      JSON.stringify(nextTextRules) !== JSON.stringify(column.textRules ?? []) ||
      JSON.stringify(nextBackgroundRules) !== JSON.stringify(column.backgroundRules ?? []));
    if (!changed && !colorsChanged) { onClose(); return; }
    onSave(numeric ? { ...appearance, coloredText: text, coloredBackground: background,
      textRules: nextTextRules.length ? nextTextRules : undefined,
      backgroundRules: nextBackgroundRules.length ? nextBackgroundRules : undefined } : appearance);
  }}>
    <input aria-label="Column name" value={name} maxLength={80} onChange={event => setName(event.target.value)} />
    {numeric && <>
      <label className="market-column-option"><input type="checkbox" checked={text} onChange={event => setText(event.target.checked)} />Colored number</label>
      <label className="market-column-option"><input type="checkbox" checked={background} onChange={event => setBackground(event.target.checked)} />Colored background</label>
      {(text || background) && <details>
        <summary>Custom color rules</summary>
        {text && <ColorRules label="Number" rules={textRules} change={setTextRules} />}
        {background && <ColorRules label="Background" rules={backgroundRules} change={setBackgroundRules} />}
      </details>}
    </>}
    <label>Edit with <select aria-label="Formula method" value={formulaMode}
        onChange={event => setFormulaMode(event.target.value === 'code' ? 'code' : 'calculation')}>
        <option value="calculation">Calculation</option><option value="code">Code</option>
      </select></label>
      {formulaMode === 'code' ? <textarea aria-label="Column formula" rows={2} value={formula} maxLength={240}
        onChange={event => setFormula(event.target.value)} />
        : <input aria-label="Column formula" value={formula} maxLength={240}
          onChange={event => setFormula(event.target.value)} />}
    <label className="market-column-option"><input type="checkbox" checked={showBoolean} onChange={event => setShowBoolean(event.target.checked)} />Add true/false</label>
    {showBoolean && <>
      <label>Rule<select aria-label="True/false rule" value={ruleMode} onChange={event => setBooleanMode(event.target.value)}>
        {numeric && <option value="comparison">Compare column value</option>}
        <option value="formula">Formula</option><option value="manual">Manual</option>
      </select></label>
      {comparing && <div className="market-column-comparison">
        <select aria-label="Comparison" value={condition} onChange={event => setCondition(event.target.value as WatchComparison['condition'])}>
          {Object.entries(WATCH_COLOR_CONDITIONS).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
        <input type="number" step="any" aria-label="Comparison value" value={threshold} onChange={event => setThreshold(event.target.value)} />
      </div>}
      {formulaCheck && <label>True/false condition<input aria-label="True/false condition" value={booleanFormula} maxLength={240}
        onChange={event => setBooleanFormula(event.target.value)} /></label>}
    </>}
    {invalid && <small role="alert">Enter a valid {comparing ? 'value' : 'formula'}.</small>}
    <div className="market-popup-editor-actions"><button type="submit" disabled={invalid || invalidRules}>Save</button><button type="button" onClick={onClose}>Cancel</button></div>
  </form>;
}

function ColorRules({ label, rules, change }: {
  label: 'Number' | 'Background'; rules: WatchColorRule[]; change: (rules: WatchColorRule[]) => void;
}) {
  function updateRule(index: number, patch: Partial<WatchColorRule>) {
    change(rules.map((rule, position) => position === index ? { ...rule, ...patch } : rule));
  }
  return <div className="market-column-rules" role="group" aria-label={label + ' color rules'}>
    {rules.map(({ condition, threshold, color }, index) => <div key={index} className="market-column-rule">
      <select aria-label={`${label} condition ${index + 1}`} value={condition}
        onChange={event => updateRule(index, { condition: event.target.value as WatchColorRule['condition'] })}>
        {Object.entries(WATCH_COLOR_CONDITIONS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <input type="number" step="any" aria-label={`${label} threshold ${index + 1}`} value={Number.isFinite(threshold) ? threshold : ''}
        onChange={event => updateRule(index, { threshold: event.target.valueAsNumber })} />
      <input type="color" aria-label={`${label} color ${index + 1}`} value={color}
        onChange={event => updateRule(index, { color: event.target.value })} />
      <button type="button" aria-label={`Remove ${label.toLowerCase()} rule ${index + 1}`}
        onClick={() => change(rules.filter((_, position) => position !== index))}>×</button>
    </div>)}
    {rules.length > 1 && <small>First matching rule wins.</small>}
    <button type="button" disabled={rules.length >= WATCH_COLOR_RULE_LIMIT}
      onClick={() => change([...rules, { condition: 'gte', threshold: 0, color: label === 'Number' ? '#3acc83' : '#244d42' }])}>
      Add {label.toLowerCase()} rule
    </button>
  </div>;
}

function cellColor(rules: WatchColorRule[] | undefined, value: number) {
  return rules?.length ? watchRuleColor(rules, value) : 'var(--value-color)';
}

const coloredText = (column: WatchColumn) => column.coloredText ?? false;
const coloredBackground = (column: WatchColumn) => column.coloredBackground ?? false;
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

function StockValue({ value, color }: { value?: string | number; color?: string }) {
  if (typeof value !== 'number') return value ?? '—';
  return <span className="market-stock-value" data-colored-text={Boolean(color) || undefined} style={color ? { color } : undefined}>{number.format(value)}</span>;
}
