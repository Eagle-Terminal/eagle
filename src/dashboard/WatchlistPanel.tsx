import { comparePins, togglePin } from '../pinOrder.ts';
import type { CSSProperties } from 'react';
import type { PanelSize } from '../workspace.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActionMenu, contextMenuHandlers, MoreActionsButton } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { normalizeSearch } from './SearchField.tsx';
import { TickerSuggestions } from './TickerSuggestions.tsx';
import { searchAssets, type SearchAsset } from '../assetSearch.ts';
import { DEFAULT_LINK_COLOR, type WatchFlag } from './marketData.ts';
import { WatchSearch } from './WatchSearch.tsx';
import type { WatchSearchResult } from './WatchSearch.tsx';
import { BulkActions, SelectItem, useMultiSelect } from '../MultiSelect.tsx';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import { WatchlistChartControls, WatchlistCharts } from './WatchlistCharts.tsx';
import { WatchlistSeasonality, WatchlistSeasonalityControls } from './WatchlistSeasonality.tsx';
import type { WatchSeasonality } from './watchSeasonalitySettings.ts';
import type { WatchCharts } from './watchChartSettings.ts';
import { WatchlistTable } from './WatchlistTable.tsx';
import { UNIVERSE_WATCHLIST_ID, companyGroupSymbols, moveWatchItem, validTicker, sortWatchSymbols, deleteWatchItem, duplicateWatchItem, watchLocalDate, isNumericWatchColumn, watchSymbolsFor, watchColumnValue, watchValue, canUseWatchSource, hasWatchScreenRules, isFixedWatchlist, canDeleteWatchItem, canTransferWatchItem, transferWatchItem, watchFolderPath, openWatchFolderPath } from './marketData.ts';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { WatchScreener } from './WatchScreener.tsx';
import { FolderColor, PinIcon } from './MarketFlags.tsx';
import { WatchlistDivider } from './WatchlistDivider.tsx';
import type { CompanyGroupColumn, DropSide, MarketData, Screener, WatchScreen, WatchFolder, WatchList, UpdateMarket, WatchTransfer, WatchSource } from './marketData.ts';
import { useWatchDrag } from './watchDrag.ts';

import { WatchActionIcon } from './WatchActionIcon.tsx';
import { formulaUsesCatalog, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';

type ExistingItem = { kind: 'folder'; item: WatchFolder } | { kind: 'list'; item: WatchList };
type AnchoredItem = ExistingItem & { anchor: HTMLButtonElement };
type Editor = AnchoredItem | { kind: 'folder' | 'list'; item?: undefined; anchor: HTMLButtonElement };
type Menu = { type: 'new'; anchor: HTMLButtonElement } | (MenuAnchor & { type: 'item'; target: ExistingItem });

function usesCatalogInFilters(data: MarketData, target: WatchSource | undefined) {
  const visited = new Set<string>();
  while (target) {
    const items = target.kind === 'list' ? data.lists : data.folders;
    const key = target.kind + ':' + target.id;
    if (visited.has(key)) return false;
    visited.add(key);
    const screen: WatchScreen | undefined = items.find(item => item.id === target?.id)?.screen;
    if (formulaUsesCatalog(screen?.condition, data.customWatchMetrics)) return true;
    if (screen?.rules?.some(rule =>
      (rule.field?.startsWith('metric:') && formulaUsesCatalog(rule.field.slice(7), data.customWatchMetrics)) ||
      ((rule.mode === 'code' || rule.mode === 'calculation' || rule.mode === 'metric') &&
        formulaUsesCatalog(rule.value, data.customWatchMetrics)))) return true;
    target = screen?.source;
  }
  return false;
}

export function WatchlistPanel({ data: savedData, symbol, selectSymbol, update, apply, floating = false, tableSize, sidebarSize, assetCatalog, linkColor }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket; apply: ApplyAction; floating?: boolean;
  tableSize: PanelSize; sidebarSize: PanelSize;
  assetCatalog: readonly SearchAsset[]; linkColor: WatchFlag;
}) {
  const symbolOptionsId = useId();
  const sidebarId = useId();
  const treeRef = useRef<HTMLElement>(null);
  const resizeStart = useRef<number | undefined>(undefined);
  const collapsed = savedData.treeCollapsed === true;
  const [treeQuery, setTreeQuery] = useState('');
  const [assetQuery, setAssetQuery] = useState('');
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState<AnchoredItem | null>(null);
  const [sharing, setSharing] = useState<AnchoredItem | null>(null);
  const [transfer, setTransfer] = useState<(AnchoredItem & { mode: WatchTransfer })>();
  const [screenEditor, setScreenEditor] = useState<{ target: ExistingItem; anchor: HTMLButtonElement; height: number }>();
  const [addAnchor, setAddAnchor] = useState<HTMLButtonElement>();
  const [tickerText, setTickerText] = useState('');
  const [assetDialog, setAssetDialog] = useState<{ symbol: string; anchor: HTMLButtonElement }>();
  const [groupView, setGroupView] = useState<{ column: CompanyGroupColumn; name: string; all: boolean; charts?: boolean } | null>(null);
  const treeDrag = useWatchDrag();
  const selection = useMultiSelect();
  const [compareMode, setCompareMode] = useState(false);
  const [openedLists, setOpenedLists] = useState<string[]>([]);
  const today = watchLocalDate();
  const date = savedData.watchDate && savedData.watchDate < today ? savedData.watchDate : today;
  const missingToday = savedData.lists.some(list => list.history?.[today] === undefined);
  useEffect(() => {
    if (missingToday) void update(current => current, { undoable: false });
  }, [missingToday, today, update]);

  const list = savedData.lists.find(item => item.id === (savedData.listId ?? UNIVERSE_WATCHLIST_ID)) ??
    savedData.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? savedData.lists[0];
  const showCharts = groupView?.charts ?? (list?.view === 'charts');
  const showSeasonality = !groupView && list?.view === 'seasonality';
  const historical = !showCharts && date !== today;
  const screener = historical ? undefined : savedData.screener;
  const target = screener ?? (list && { kind: 'list' as const, id: list.id });
  const catalogFilters = usesCatalogInFilters(savedData, target);
  const catalogColumns = list?.columns?.some(column =>
    (column.metricKey && !column.formula && metricIdFromFormula(column.metricKey)) ||
    formulaUsesCatalog(column.formula, savedData.customWatchMetrics) ||
    formulaUsesCatalog(column.booleanFormula, savedData.customWatchMetrics));
  const metricSymbols = !historical && !showCharts && target && (catalogColumns || catalogFilters)
    ? watchSymbolsFor(savedData, target, true).sort() : [];
  const snapshots = useMetricSnapshots(metricSymbols, true);
  const data = Object.keys(snapshots).length ? {
    ...savedData, resolvedMetrics: Object.fromEntries(Object.entries(snapshots).map(([ticker, entry]) => [ticker, entry.values])),
  } : savedData;
  const filter = normalizeSearch(treeQuery);
  const assetFilter = normalizeSearch(assetQuery);
  const matches = (name: string) => normalizeSearch(name).includes(filter);
  const screenedView = Boolean(groupView || screener || !historical && list?.screen);
  const editableUniverse = Boolean(list && !list.flag && !list.screen?.source && !historical && !groupView && !screener);
  const datedSymbols = historical ? list?.history?.[date] : undefined;
  const grouped = groupView ? companyGroupSymbols(data, groupView.column, groupView.name) : [];
  const candidates = groupView ? (groupView.all ? grouped : grouped.slice(0, 20)) : historical ? datedSymbols ?? [] :
    screener ? watchSymbolsFor(data, screener) : list ? watchSymbolsFor(data, { kind: 'list', id: list.id }) : [];
  const emptyUniverse = !historical && !groupView && !candidates.length && target && (screener || list?.screen) &&
    !watchSymbolsFor(data, target, true).length;
  const typedTickers = tickerText.toUpperCase().split(/[,;\s]+/).filter(Boolean);
  const knownTickers = useMemo(() => new Map(assetCatalog.flatMap(({ ticker, alias }) =>
    alias ? [[ticker, ticker], [alias, ticker]] : [[ticker, ticker]])), [assetCatalog]);
  const tickers = [...new Set(typedTickers.map(value => knownTickers.get(value) ?? value))];
  const invalidTicker = tickers.find(value => !validTicker(value));
  const incompleteName = typedTickers.some(value => !knownTickers.has(value)) && tickerText.split(/[,;]/).some(part => {
    const query = normalizeSearch(part);
    const asset = searchAssets(assetCatalog, query, 1)[0];
    return asset?.name && normalizeSearch(asset.name).includes(query) &&
      ![asset.ticker, asset.alias].some(value => value && normalizeSearch(value).includes(query));
  });
  const canAdd = tickers.length > 0 && !incompleteName && !invalidTicker;
  const sort = groupView ? undefined : list?.sort;
  const symbols = sortWatchSymbols(candidates, historical && sort && isNumericWatchColumn(sort.id) ? undefined : sort, (id, ticker) => {
    const column = list?.columns?.find(item => item.id === id);
    return column ? watchColumnValue(data, column, ticker) : watchValue(id, ticker, data);
  }).filter(value => {
    if (!showCharts && !normalizeSearch(value + ' ' + (data.companies?.[value]?.theme ?? '')).includes(assetFilter)) return false;
    if (groupView || !screener || screener.direction === 'all') return true;
    const daily = data.watchMetrics?.[value]?.PCT_D;
    return daily !== undefined && (screener.direction === 'up' ? daily > 0 : daily < 0);
  });
  const pinPositions = new Map((data.pinnedWatchSymbols ?? []).map((ticker, index) => [ticker, index]));
  const pinned = new Set(pinPositions.keys());
  const orderedSymbols = symbols.sort((a, b) => (pinPositions.get(a) ?? pinPositions.size) - (pinPositions.get(b) ?? pinPositions.size));
  const index = symbol ? orderedSymbols.indexOf(symbol) : -1;

  function toggleFolder(folder: WatchFolder, expand?: boolean) {
    void update(current => ({ ...current, folders: expand ? openWatchFolderPath(current.folders, folder.id) :
      current.folders.map(item => item.id === folder.id ? { ...item, closed: !item.closed } : item) }));
  }

  const treeResults: WatchSearchResult[] = [
    ...data.folders.map(folder => ({
      key: `folder:${folder.id}`, title: folder.name, detail: 'Folder',
      choose: () => {
        setTreeQuery('');
        toggleFolder(folder, true);
        treeRef.current?.ownerDocument.getElementById(`${symbolOptionsId}-folder-${folder.id}`)?.scrollIntoView?.({ block: 'nearest' });
      },
    })),
    ...data.lists.map(item => ({
      key: `list:${item.id}`, title: item.name, detail: data.folders.find(folder => folder.id === item.folderId)?.name ?? 'Watchlist',
      choose: () => {
        const folder = data.folders.find(folder => folder.id === item.folderId);
        if (folder) toggleFolder(folder, true);
        setTreeQuery('');
        changeList(item);
      },
    })),
  ].filter(item => matches(item.title));

  const listSymbols = (item: WatchList) => historical ? item.history?.[date] ?? [] : watchSymbolsFor(data, { kind: 'list', id: item.id });
  const menuTarget = menu?.type === 'item' ? menu.target : undefined;
  const canDeleteMenuTarget = menuTarget !== undefined && canDeleteWatchItem(data, menuTarget.kind, menuTarget.item.id);
  const menuTickers = menuTarget?.kind === 'folder' ? watchSymbolsFor(data, { kind: 'folder', id: menuTarget.item.id })
    : menuTarget ? listSymbols(menuTarget.item) : [];
  const menuTicker = symbol && menuTickers.includes(symbol) ? symbol : menuTickers[0];

  function openAlertDialog(anchor: HTMLButtonElement) {
    if (!menuTicker) return;
    setAssetDialog({ symbol: menuTicker, anchor });
    setMenu(null);
  }
  const searchAll = !showCharts && !groupView && data.searchAllAssets === true;
  const searchableSymbols = searchAll ? [...new Set([
    ...candidates, ...data.lists.flatMap(item => [...listSymbols(item), ...item.symbols]), ...Object.keys(data.watchMetrics ?? {}), ...Object.keys(data.companies ?? {}),
  ])] : [];
  const assetResults: WatchSearchResult[] = (showCharts ? [] : searchAll ? searchableSymbols : symbols).flatMap(ticker => {
    const theme = data.companies?.[ticker]?.theme;
    if (!normalizeSearch(ticker + ' ' + (theme ?? '')).includes(assetFilter)) return [];
    const owner = list && listSymbols(list).includes(ticker) ? list : data.lists.find(item => listSymbols(item).includes(ticker));
    return [{
      key: ticker, title: ticker, detail: theme ?? owner?.name ?? '',
      choose: () => {
        if (searchAll && owner && owner.id !== list?.id) changeList(owner);
        selectSymbol(ticker);
        setAssetQuery('');
      },
    }];
  });

  if (showCharts) {
    for (const item of data.lists) if (normalizeSearch(item.name).includes(assetFilter)) {
      assetResults.push({ key: 'list:' + item.id, title: item.name, detail: 'Watchlist', choose: () => {
        changeList(item, true);
        setAssetQuery('');
      } });
    }
    const groupResults: WatchSearchResult[] = [];
    for (const column of ['Sector', 'Theme'] as const) {
      const groups = new Set(Object.keys(data.companies ?? {}).map(ticker => watchValue(column, ticker, data)));
      for (const name of groups) if (typeof name === 'string' && name && normalizeSearch(name).includes(assetFilter)) {
        groupResults.push({ key: column + ':' + name, title: name, detail: column, choose: () => {
          setGroupView({ column, name, all: false, charts: true });
          setAssetQuery('');
        } });
      }
    }
    assetResults.push(...groupResults);
  }

  function closeAddAssets() {
    setAddAnchor(undefined);
    setTickerText('');
  }

  function normalizeTickerPaste(text: string) {
    const lines = text.trim().split(/\r\n?|\n/);
    if (lines.length < 2) return text.replace(/[\r\n]/g, ' ');
    const [firstLine, ...remaining] = lines;
    const header = firstLine.trim();
    const sharedList = data.lists.find(item => item.name === header);
    const hasHeader = sharedList && (!validTicker(header) || (remaining.length === 1 && remaining[0] === sharedList.symbols.join(', ')));
    return (hasHeader ? remaining : lines).join(' ');
  }

  function changeSeasonalitySettings(changes: Partial<WatchSeasonality>) {
    if (!list) return;
    void update(current => ({
      ...current,
      lists: current.lists.map(item => item.id === list.id ? { ...item, seasonality: { ...item.seasonality, ...changes } } : item),
    }));
  }

  function changeChartSettings(changes: Partial<WatchCharts>) {
    if (!list) return;
    void update(current => ({
      ...current, lists: current.lists.map(item => item.id === list.id ? { ...item, charts: { ...item.charts, ...changes } } : item),
    }));
  }

  function changeList(item: WatchList, charts = false) {
    setCompareMode(false);
    setGroupView(null);
    void update(current => ({ ...current, listId: item.id, screener: undefined, lists: charts
      ? current.lists.map(list => list.id === item.id ? { ...list, view: 'charts' } : list) : current.lists }));
    closeAddAssets();
  }

  function saveScreener(target: ExistingItem, screen?: WatchScreen) {
    const source = { kind: target.kind, id: target.item.id };
    void update(current => {
      if (screen?.source && !canUseWatchSource(current, source, screen.source)) return current;
      const next = {
        ...current, listId: target.kind === 'list' ? source.id : current.listId,
        watchDate: screen ? undefined : current.watchDate,
        screener: target.kind === 'folder' && screen ? { ...source, direction: 'all' as const } : undefined,
      };
      if (target.kind === 'folder') next.folders = current.folders.map(item => item.id === source.id ? { ...item, screen } : item);
      else next.lists = current.lists.map(item => item.id === source.id ? { ...item, screen } : item);
      return next;
    });
    closeAddAssets();
    setAssetQuery('');
    if (screen) setGroupView(null);
    setScreenEditor(undefined);
  }

  async function addTickers() {
    if (!list || !editableUniverse || !canAdd) return;
    const saved = await update(current => {
      const target = current.lists.find(item => item.id === list.id);
      if (!target || target.flag || target.screen?.source || current.screener) return current;
      return {
        ...current,
        ...(linkColor === DEFAULT_LINK_COLOR ? { symbol: tickers[0] } : { linkSymbols: { ...current.linkSymbols, [linkColor]: tickers[0] } }),
        lists: current.lists.map(item => item === target
          ? { ...item, symbols: [...new Set([...item.symbols, ...tickers])] } : item),
      };
    });
    if (!saved) return;
    closeAddAssets();
    setAssetQuery('');
  }

  function moveList(id: string, folderId: string | null, target?: string, side: DropSide = 'after') {
    void update(current => {
      const source = current.lists.find(item => item.id === id);
      if (!source || ((source.flag || isFixedWatchlist(source)) && folderId !== source.folderId) || (folderId !== null && !current.folders.some(item => item.id === folderId)) ||
          (target && !current.lists.some(item => item.id === target && item.folderId === folderId))) return current;
      if (current.lists.some(item => item.id !== id && item.folderId === folderId &&
          normalizeSearch(item.name) === normalizeSearch(source.name))) return current;
      const lists = current.lists.map(item => item.id === id ? { ...item, folderId, pinned: item.folderId === folderId ? item.pinned : undefined, pinOrder: item.folderId === folderId ? item.pinOrder : undefined } : item);
      const folders = openWatchFolderPath(current.folders, folderId);
      return { ...current, folders, lists: moveWatchItem(lists, item => item.id, id, target, side) };
    });
  }

  function rowMenu(target: ExistingItem) {
    return contextMenuHandlers<HTMLDivElement>(({ anchor, point }) => {
      const button = anchor.querySelector<HTMLButtonElement>('.dashboard-more');
      if (button) setMenu({ type: 'item', target, anchor: button, point });
    });
  }

  function actions(target: ExistingItem) {
    const menuOpen = menu?.type === 'item' && menu.target.kind === target.kind && menu.target.item.id === target.item.id;
    const editorOpen = editor?.kind === target.kind && editor.item?.id === target.item.id;
    const screenOpen = screenEditor?.target.kind === target.kind && screenEditor.target.item.id === target.item.id;
    const transferOpen = transfer?.kind === target.kind && transfer.item.id === target.item.id;
    return <MoreActionsButton label={`Options for ${target.item.name}`} expanded={menuOpen || editorOpen || screenOpen || transferOpen}
      onClick={event => {
        const anchor = event.currentTarget;
        if (editorOpen) setEditor(null);
        if (screenOpen) setScreenEditor(undefined);
        if (transferOpen) setTransfer(undefined);
        setMenu(menuOpen || editorOpen || screenOpen || transferOpen ? null : { type: 'item', target, anchor });
      }} />;
  }

  function pinButton(target: ExistingItem) {
    return <button type="button" className="pin-button" aria-label={'Pin ' + target.item.name + (target.kind === 'list' && target.item.folderId !== null ? ' in folder' : '')}
      aria-pressed={Boolean(target.item.pinned)} onClick={() => void update(current => {
        const items = [...current.folders, ...current.lists];
        return target.kind === 'folder'
          ? { ...current, folders: current.folders.map(item => item.id === target.item.id ? { ...item, ...togglePin(item, items) } : item) }
          : { ...current, lists: current.lists.map(item => item.id === target.item.id ? { ...item, ...togglePin(item, items) } : item) };
      })}><PinIcon /></button>;
  }

  function renderList(item: WatchList, depth = 0) {
    return <div key={item.id} className="market-tree-row market-list-row" style={treeIndent(depth)} data-nested={item.folderId !== null || undefined}
      data-active={!screener && list?.id === item.id || undefined}
      data-screened={hasWatchScreenRules(item.screen) || undefined} {...rowMenu({ kind: 'list', item })}
      {...treeDrag.drag('list', item.id)}
      {...treeDrag.drop(`list:${item.id}`, source => source.kind === 'list' && source.id !== item.id,
        (source, side) => moveList(source.id, item.folderId, item.id, side === 'before' ? 'before' : 'after'))}>
      {selection.active && <SelectItem label={item.name} checked={selection.ids.has('list:' + item.id)} onChange={() => selection.toggle('list:' + item.id)} />}
      <FolderColor name={item.name} color={item.color} onChange={color => void update(current => ({
        ...current, lists: current.lists.map(candidate => candidate.id === item.id ? { ...candidate, color } : candidate),
      }))} />
      <button type="button" className="market-tree-name" aria-pressed={!screener && list?.id === item.id} onClick={() =>
        selection.active ? selection.toggle('list:' + item.id) : changeList(item)}>{item.name}</button>
      <span className="market-asset-count" aria-label={`${listSymbols(item).length} assets in ${item.name}`}>{listSymbols(item).length}</span>
      {pinButton({ kind: 'list', item })}
      {actions({ kind: 'list', item })}
    </div>;
  }

  function toggleSidebar() {
    if (!collapsed) {
      setMenu(null);
      setEditor(null);
      setSharing(null);
      setDeleting(null);
      setScreenEditor(undefined);
      setTransfer(undefined);
    }
    void update(current => ({ ...current, treeCollapsed: !current.treeCollapsed }));
  }

  function setDirection(direction: Screener['direction']) {
    void update(current => current.screener ? { ...current, screener: { ...current.screener, direction } } : current);
  }

  const treeIndent = (depth: number): CSSProperties => depth > 0 ? { paddingInlineStart: 4 + Math.min(depth, 5) * 9 } : {};

  function renderFolder(folder: WatchFolder, depth: number, includeAll: boolean) {
    const matchingFolder = includeAll || matches(folder.name);
    const children = renderChildren(folder.id, depth + 1, matchingFolder);
    if (!matchingFolder && !children.some(Boolean)) return null;
    const expanded = !folder.closed || !!filter;
    return <Fragment key={folder.id}>
      <div className="market-tree-row market-tree-folder" style={treeIndent(depth)} id={symbolOptionsId + '-folder-' + folder.id}
        {...rowMenu({ kind: 'folder', item: folder })} {...treeDrag.drag('folder', folder.id)}
        {...treeDrag.drop('folder:' + folder.id, source => source.kind === 'list' || source.kind === 'folder' &&
          source.id !== folder.id && data.folders.find(item => item.id === source.id)?.parentId === folder.parentId,
        (source, side) => {
          if (source.kind === 'list') moveList(source.id, folder.id);
          else void update(current => ({ ...current, folders: moveWatchItem(current.folders, item => item.id, source.id,
            folder.id, side === 'before' ? 'before' : 'after') }));
        }, 'vertical', source => source.kind === 'list')}>
        {selection.active && <SelectItem label={folder.name} checked={selection.ids.has('folder:' + folder.id)}
          onChange={() => selection.toggle('folder:' + folder.id)} />}
        <button type="button" className="market-tree-name" aria-expanded={expanded} onClick={() => {
          if (selection.active) selection.toggle('folder:' + folder.id);
          else if (!filter) toggleFolder(folder);
        }}><span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{folder.name}</button>
        {pinButton({ kind: 'folder', item: folder })}
        {actions({ kind: 'folder', item: folder })}
      </div>
      {expanded && children}
    </Fragment>;
  }

  function renderChildren(parentId: string | null, depth: number, includeAll: boolean): React.ReactNode[] {
    const children: ExistingItem[] = [
      ...data.folders.filter(item => (item.parentId ?? null) === parentId).map(item => ({ kind: 'folder' as const, item })),
      ...data.lists.filter(item => item.folderId === parentId && (includeAll || matches(item.name))).map(item => ({ kind: 'list' as const, item })),
    ];
    return children.sort((a, b) => comparePins(a.item, b.item)).map(child => child.kind === 'folder'
      ? renderFolder(child.item, depth, includeAll) : renderList(child.item, Math.max(0, depth - 1)));
  }

  const picked = [
    ...data.folders.filter(item => selection.ids.has('folder:' + item.id)).map(item => ({ kind: 'folder' as const, item })),
    ...data.lists.filter(item => selection.ids.has('list:' + item.id)).map(item => ({ kind: 'list' as const, item })),
  ];
  const availableDestinations = [{ id: null, label: 'No folder' }, ...data.folders.map(item => ({
    id: item.id, label: watchFolderPath(data.folders, item.id).map(folder => folder.name).join(' / '),
  }))];
  const removable = picked.filter(({ kind, item }) => canDeleteWatchItem(data, kind, item.id));
  const transfers = (['move', 'copy'] as const).map(mode => ({
    label: mode === 'move' ? 'Move to' : 'Copy to',
    destinations: availableDestinations.filter(destination => picked.every(({ kind, item }) =>
      canTransferWatchItem(data, { kind, id: item.id }, destination.id, mode))),
    run: (destination?: string | null) => {
      void update(current => picked.reduce((next, { kind, item }) =>
        transferWatchItem(next, { kind, id: item.id }, destination ?? null, mode), current));
      selection.exit();
    },
  }));
  const shareSelection = picked.map(({ kind, item }) => item.name + '\n' +
    watchSymbolsFor(data, { kind, id: item.id }).join(', ')).join('\n\n');
  const editorForm = editor && <WatchEditor key={editor.item?.id ?? editor.kind} editor={editor} data={data}
    defaultFolder={list?.folderId ?? ''} onClose={() => {
      setEditor(null);
      editor.anchor?.focus({ preventScroll: true });
    }} update={update} onShare={target => { setSharing({ ...target, anchor: editor.anchor }); setEditor(null); }} />;

  return <div className="market-watchlist" data-watch-drag={treeDrag.source ? true : undefined}
    style={data.treeResizable && data.treeWidth !== undefined ? { '--watch-tree-width': data.treeWidth + 'px' } as CSSProperties : undefined}
    data-tree-right={data.treeOnRight || undefined} data-tree-collapsed={collapsed || undefined}>
    <aside ref={treeRef} id={sidebarId} className="market-watch-tree" data-size={sidebarSize} aria-label="Folders and watchlists" hidden={collapsed}>
      <WatchSearch label="Search watchlists" value={treeQuery} onChange={setTreeQuery} results={treeResults}>
        <button className="market-compact-button market-plus" type="button" aria-label="Create folder or watchlist" aria-haspopup="menu"
          aria-expanded={menu?.type === 'new'} onClick={event => setMenu(menu?.type === 'new' ? null : { type: 'new', anchor: event.currentTarget })}>+</button>
      </WatchSearch>
      {selection.active && <BulkActions count={picked.length} share={shareSelection} onExit={selection.exit} actions={[
        { label: 'Open', run: () => {
          const lists = picked.flatMap(target => target.kind === 'list' ? [target.item.id] : []);
          setOpenedLists(lists);
          void update(current => ({ ...current, folders: picked.filter(target => target.kind === 'folder')
            .reduce((folders, target) => openWatchFolderPath(folders, target.item.id), current.folders) }));
          const first = data.lists.find(item => item.id === lists[0]);
          if (first) changeList(first);
          selection.exit();
        } },
        ...transfers,
        ...(removable.length ? [{ label: 'Delete', confirm: true, run: () => {
          void update(current => removable.reduce((next, { kind, item }) => deleteWatchItem(next, kind, item.id), current));
          selection.exit();
        } }] : []),
      ]} />}
      {openedLists.length > 1 && <div className="multi-select-tools" role="group" aria-label="Open watchlists">
        {data.lists.filter(item => openedLists.includes(item.id)).map(item => <button key={item.id} type="button" onClick={() => changeList(item)}>{item.name}</button>)}
        <button type="button" onClick={() => setOpenedLists([])}>Close tabs</button>
      </div>}
      {deleting && <ActionMenu anchor={deleting.anchor} alignEnd dialog label="Delete from Watchlist" onClose={() => setDeleting(null)}>
        <DeleteForm label={`Confirm deletion of ${deleting.item.name}`} confirmLabel="Delete"
        onCancel={() => setDeleting(null)} onConfirm={() => {
          void update(current => deleteWatchItem(current, deleting.kind, deleting.item.id));
          setDeleting(null);
        }}>
        <p>Delete “{deleting.item.name}”?</p>
        {deleting.kind === 'folder' && data.lists.some(item => item.folderId === deleting.item.id && !item.flag) &&
          <p>Watchlists in this folder will move out of it.</p>}
        {data.lists.some(item => item.flag && (deleting.kind === 'folder' ? item.folderId === deleting.item.id : item.id === deleting.item.id)) &&
          <p>Flags for deleted color lists will be cleared.</p>}
        </DeleteForm>
      </ActionMenu>}
      {sharing && <ActionMenu anchor={sharing.anchor} alignEnd dialog label="Share Watchlist" onClose={() => setSharing(null)}>
        <WatchShare key={sharing.item.id} target={sharing} data={data} close={() => setSharing(null)} />
      </ActionMenu>}
      {renderChildren(null, 0, false)}
      {treeDrag.source?.kind === 'list' && <div className="market-tree-drop-root"
        {...treeDrag.drop('root', source => source.kind === 'list', source => moveList(source.id, null), 'vertical', () => true)}>No folder</div>}
      {transfer && <ActionMenu anchor={transfer.anchor} alignEnd dialog
        label={(transfer.mode === 'copy' ? 'Copy ' : 'Move ') + transfer.item.name} onClose={() => setTransfer(undefined)}>
        <WatchTransferForm data={data} transfer={transfer} update={update} onClose={() => setTransfer(undefined)} />
      </ActionMenu>}
      {editor && <ActionMenu anchor={editor.anchor} alignEnd dialog label={editor.item
        ? editor.kind === 'folder' ? 'Edit folder' : 'Edit watchlist'
        : editor.kind === 'folder' ? 'Create folder' : 'Create watchlist'}
        onClose={() => setEditor(null)}>{editorForm}</ActionMenu>}
      {menu && <ActionMenu anchor={menu.anchor} point={menu.type === 'item' ? menu.point : undefined} alignEnd label="Watchlist options" onClose={() => setMenu(null)}>
        {menu.type === 'new' ? <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setEditor({ kind: 'folder', anchor: menu.anchor }); setMenu(null); }}>Create folder</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setEditor({ kind: 'list', anchor: menu.anchor }); setMenu(null); }}>Create watchlist</button>
        </> : <>
          {menu.target.kind === 'list' && <>
            {(['columns', 'charts', 'seasonality'] as const).map(view => <button type="button" key={view} role="menuitemradio" tabIndex={-1}
              aria-checked={((menu.target.item as WatchList).view ?? 'columns') === view}
              onClick={() => {
                const item = menu.target.item as WatchList;
                changeList(item);
                void update(current => ({ ...current, lists: current.lists.map(candidate => candidate.id === item.id ? { ...candidate, view } : candidate) }));
                setMenu(null);
              }}><WatchActionIcon kind={view} />
              {view === 'charts' ? 'Lot of Charts' : view === 'seasonality' ? 'Seasonality' : 'Columns'}</button>)}
            <hr className="action-menu-divider" />
          </>}
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            const metrics = menu.anchor.closest('.dashboard-grid')?.querySelector('[data-kind="fundamentals"]');
            const height = Math.max(100, Math.round((metrics?.getBoundingClientRect().height || 360) / 2));
            setScreenEditor({ target: menu.target, anchor: menu.anchor, height });
            setMenu(null);
          }}><WatchActionIcon kind="screener" />Screener</button>
          <button type="button" role="menuitem" tabIndex={-1} disabled={!menuTicker}
            onClick={() => openAlertDialog(menu.anchor)}><WatchActionIcon kind="alert" />Add alert</button>
          <hr className="action-menu-divider" />
          {(menu.target.kind === 'folder' || !isFixedWatchlist(menu.target.item)) &&
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
              setEditor({ ...menu.target, anchor: menu.anchor });
              setMenu(null);
            }}><WatchActionIcon kind="edit" />Edit</button>}
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            selection.start(menu.target.kind + ':' + menu.target.item.id); setMenu(null);
          }}><WatchActionIcon kind="select" />Select</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            const { kind, item } = menu.target;
            void update(current => duplicateWatchItem(current, kind, item.id));
            setTreeQuery('');
            setMenu(null);
          }}><WatchActionIcon kind="duplicate" />Duplicate</button>
          <hr className="action-menu-divider" />
          {(['move', 'copy'] as const).map(mode => <button key={mode} type="button" role="menuitem" tabIndex={-1}
            disabled={!([null, ...data.folders.map(folder => folder.id)]).some(destination =>
              canTransferWatchItem(data, { kind: menu.target.kind, id: menu.target.item.id }, destination, mode))}
            onClick={() => { setTransfer({ ...menu.target, anchor: menu.anchor, mode }); setMenu(null); }}>
            <WatchActionIcon kind={mode} />{mode === 'move' ? 'Move to' : 'Copy to'}
          </button>)}
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setSharing({ ...menu.target, anchor: menu.anchor }); setMenu(null); }}><WatchActionIcon kind="share" />Share</button>
          <button type="button" role="menuitem" tabIndex={-1} className="menu-remove" disabled={!canDeleteMenuTarget}
            title={!canDeleteMenuTarget ? 'This item is fixed' : undefined} onClick={() => {
              setEditor(null);
              setSharing(null);
              setDeleting({ ...menu.target, anchor: menu.anchor });
              setMenu(null);
            }}><WatchActionIcon kind="delete" />{menu.target.kind === 'folder' ? 'Delete folder' : 'Delete watchlist'}</button>
        </>}
      </ActionMenu>}
    </aside>
    {screenEditor && <ActionMenu anchor={screenEditor.anchor} alignEnd dialog maxHeight={screenEditor.height} label="Screener"
      onClose={() => setScreenEditor(undefined)}>
      <WatchScreener data={data} target={{ kind: screenEditor.target.kind, id: screenEditor.target.item.id }} screen={screenEditor.target.item.screen}
        onSave={screen => saveScreener(screenEditor.target, screen)} onClose={() => setScreenEditor(undefined)} />
    </ActionMenu>}
    {assetDialog && <AssetContextMenu request={{ ...assetDialog, id: assetDialog.symbol }} initialMode="alert"
      data={data} list={list} editableSource={false} selectSymbol={selectSymbol} update={update} apply={apply}
      onClose={() => setAssetDialog(undefined)} onSelect={() => setAssetDialog(undefined)} />}
    <WatchlistDivider sidebarId={sidebarId} collapsed={collapsed} onToggle={toggleSidebar}
      right={data.treeOnRight} resize={data.treeResizable ? (delta, final) => {
        const node = treeRef.current;
        const frame = node?.parentElement;
        if (!frame) return;
        const scale = frame.getBoundingClientRect().width / frame.offsetWidth || 1;
        const start = resizeStart.current ??= node.getBoundingClientRect().width / scale || data.treeWidth || 132;
        const next = Math.max(100, Math.min(1200, frame.clientWidth - 56, start + delta / scale));
        if (final) {
          resizeStart.current = undefined;
          frame.style.removeProperty('--watch-tree-preview');
          void update(current => ({ ...current, treeWidth: next, treeCollapsed: undefined }));
        } else frame.style.setProperty('--watch-tree-preview', next + 'px');
      } : undefined} onCancelResize={() => {
        resizeStart.current = undefined;
        treeRef.current?.parentElement?.style.removeProperty('--watch-tree-preview');
      }} />
    <div className="market-watch-content" data-size={tableSize}>
      {(groupView || compareMode) && <div className="market-tools market-company-group">
        <button className="market-compact-button" type="button" aria-label="Back to watchlist" onClick={() => {
          setCompareMode(false);
          if (groupView) { setGroupView(null); setAssetQuery(''); }
        }}><WatchArrow direction="left" /></button>
        {compareMode ? <strong>Compare assets</strong> : groupView && <>
          <strong>{groupView.name}</strong>
          <button type="button" aria-pressed={groupView.all} title={groupView.all ? 'Show top 20' : 'Show all'}
            onClick={() => setGroupView({ ...groupView, all: !groupView.all })}>{groupView.all ? 'All' : 'Top 20'}</button>
          <button type="button" onClick={() => setGroupView({ ...groupView, charts: !showCharts })}>{showCharts ? 'Columns' : 'Lot of Charts'}</button>
        </>}
      </div>}
      <WatchSearch label={showCharts ? 'Search watchlists, sectors and themes' : 'Search assets'} value={assetQuery} onChange={setAssetQuery} results={assetResults}
        filters={showCharts || groupView ? undefined : <div className="market-search-scopes" role="group" aria-label="Search scope">
          {[false, true].map(all => <button key={String(all)} type="button" aria-pressed={searchAll === all} onClick={() => {
            if (searchAll !== all) void update(current => ({ ...current, searchAllAssets: all }));
          }}>{all ? 'All assets' : 'Current watchlist'}</button>)}
        </div>}>
        <button className="market-compact-button market-plus" type="button" aria-label="Add asset" aria-haspopup="dialog" aria-expanded={Boolean(addAnchor)}
          disabled={!editableUniverse} onClick={event => addAnchor ? closeAddAssets() : setAddAnchor(event.currentTarget)}>+</button>
        {showSeasonality ? list && <WatchlistSeasonalityControls settings={list.seasonality} change={changeSeasonalitySettings} />
          : showCharts ? list && <WatchlistChartControls settings={list.charts} change={changeChartSettings} /> : <>
          {!floating && !groupView && <input className="market-watch-date" type="date" aria-label="Watchlist date"
            value={date} max={today} onChange={event => {
              const selectedDate = event.target.value;
              if (selectedDate && selectedDate > today) return;
              closeAddAssets();
              setAssetQuery('');
              void update(current => ({ ...current, watchDate: selectedDate && selectedDate !== today ? selectedDate : undefined }));
            }} />}
          <button className="market-compact-button" type="button" aria-label="Previous asset" disabled={index <= 0} onClick={() => selectSymbol(orderedSymbols[index - 1])}><WatchArrow direction="left" /></button>
          <button className="market-compact-button" type="button" aria-label="Next asset" disabled={index >= symbols.length - 1}
            onClick={() => selectSymbol(orderedSymbols[index + 1])}><WatchArrow direction="right" /></button>
        </>}
      </WatchSearch>
      {screener && !groupView && <div className="market-tools">
        <label>Screener <select value={screener.direction} onChange={event => setDirection(event.target.value as Screener['direction'])}>
          <option value="all">All</option><option value="up">Gainers</option><option value="down">Decliners</option>
        </select></label>
        <button type="button" onClick={() => void update(current => ({ ...current, screener: undefined }))}>Back</button>
      </div>}
      {addAnchor && !historical && <ActionMenu anchor={addAnchor} dialog label="Add assets" onClose={closeAddAssets}>
        <form className="market-ticker-form" onSubmit={event => { event.preventDefault(); void addTickers(); }}>
          <TickerSuggestions value={tickerText} onChange={setTickerText} symbols={assetCatalog} validTickers={canAdd}
            invalid={Boolean(invalidTicker)} normalizePaste={normalizeTickerPaste} />
          {invalidTicker && <small role="status">Invalid ticker: {invalidTicker}</small>}
        </form>
      </ActionMenu>}
      {showSeasonality && list ? <WatchlistSeasonality closes={data.priceHistory} symbols={orderedSymbols} selected={symbol} settings={list.seasonality} />
        : showCharts && list ? <WatchlistCharts symbols={orderedSymbols} selected={symbol} select={selectSymbol} settings={list.charts} />
        : <WatchlistTable key={list?.id ?? 'empty'} list={list} data={data} symbols={orderedSymbols} pinned={pinned} historical={historical} flags={historical ? undefined : data.flags} selected={symbol} selectSymbol={selectSymbol}
        showCompare={compareMode} onCompare={() => setCompareMode(true)}
        readOnly={groupView !== null} openGroup={historical || groupView ? undefined : (column, name) => {
          setCompareMode(false);
          setGroupView({ column, name, all: false });
          setAssetQuery('');
          closeAddAssets();
        }}
        update={update} apply={apply} rowDragEnabled={!historical && !screenedView} emptyMessage={historical && list && !datedSymbols ? 'No history saved for this date.' :
          emptyUniverse ? 'No assets in the Screener universe.' : assetFilter || screenedView ? 'No assets found.' :
          list ? 'This watchlist is empty.' : 'Create a watchlist to add assets.'} />}
    </div>
  </div>;
}

function WatchTransferForm({ data, transfer, update, onClose }: {
  data: MarketData; transfer: AnchoredItem & { mode: WatchTransfer }; update: UpdateMarket; onClose: () => void;
}) {
  const [destination, setDestination] = useState('');
  const [failed, setFailed] = useState(false);
  const source = { kind: transfer.kind, id: transfer.item.id };
  const verb = transfer.mode === 'copy' ? 'Copy' : 'Move';
  const options = [{ id: null, value: 'root', name: transfer.kind === 'folder' ? 'Top level' : 'No folder' },
    ...data.folders.map(folder => ({ id: folder.id, value: 'folder:' + folder.id,
      name: watchFolderPath(data.folders, folder.id).map(item => item.name).join(' / '),
    }))].filter(option => canTransferWatchItem(data, source, option.id, transfer.mode));
  const selected = options.find(option => option.value === destination);
  return <form className="market-popup-editor" onSubmit={async event => {
    event.preventDefault();
    if (!selected) return;
    if (await update(current => transferWatchItem(current, source, selected.id, transfer.mode))) onClose();
    else setFailed(true);
  }}>
    <select autoFocus aria-label="Destination folder" value={destination} onChange={event => { setDestination(event.target.value); setFailed(false); }}>
      <option value="" disabled>Choose a destination</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.name}</option>)}
    </select>
    {failed && <small role="alert">This destination is no longer available.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!selected}>{verb}</button><button type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}

function WatchEditor({ editor, data, defaultFolder, onClose, update, onShare }: {
  editor: Editor; data: MarketData; defaultFolder: string; onClose: () => void; update: UpdateMarket;
  onShare: (target: ExistingItem) => void;
}) {
  const [name, setName] = useState(editor.item?.name ?? '');
  const [folderId, setFolderId] = useState(defaultFolder);
  const [error, setError] = useState(false);

  async function save() {
    const value = name.trim();
    if (!value) return;
    const id = editor.item?.id ?? crypto.randomUUID();
    const saved = await update(current => {
      const previousList = current.lists.find(list => list.id === id);
      const destination = previousList ? previousList.folderId : current.folders.some(folder => folder.id === folderId) ? folderId : null;
      const previousFolder = current.folders.find(folder => folder.id === id);
      const siblings = editor.kind === 'folder' ? current.folders.filter(folder => folder.parentId === previousFolder?.parentId) :
        current.lists.filter(item => item.folderId === destination);
      if (siblings.some(item => item.id !== id && normalizeSearch(item.name) === normalizeSearch(value))) return current;
      if (editor.kind === 'folder') {
        if (!editor.item) return { ...current, folders: [...current.folders, { id, name: value }] };
        return { ...current, folders: current.folders.map(item => item.id === id ? { ...item, name: value } : item) };
      }
      if (editor.item) return { ...current, lists: current.lists.map(item => item.id === id ? { ...item, name: value } : item) };
      const folders = current.folders.map(item => item.id === destination && item.closed ? { ...item, closed: false } : item);
      return { ...current, folders, listId: id, screener: undefined,
        lists: [...current.lists, { id, name: value, folderId: destination, symbols: [] }] };
    });
    if (!saved) { setError(true); return; }
    onClose();
  }

  return <form className="market-popup-editor" aria-label="Configure Watchlist"
    onSubmit={event => { event.preventDefault(); void save(); }}>
    <input aria-label="Name" placeholder="Name" value={name} maxLength={80}
      onChange={event => { setName(event.target.value); setError(false); }} />
    {editor.kind === 'list' && !editor.item && <select aria-label="Watchlist folder" value={folderId}
      onChange={event => { setFolderId(event.target.value); setError(false); }}>
      <option value="">No folder</option>
      {data.folders.map(folder => <option key={folder.id} value={folder.id}>{watchFolderPath(data.folders, folder.id).map(item => item.name).join(' / ')}</option>)}
    </select>}
    {error && <small role="alert">That name already exists here.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!name.trim()}>Save</button>
      <button type="button" onClick={onClose}>Cancel</button>
      {editor.item && <button type="button" onClick={() => onShare(editor)}>Share</button>}
    </div>
  </form>;
}

function WatchArrow({ direction }: { direction: 'left' | 'right' }) {
  return <svg className="market-watch-arrow" data-direction={direction} viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.5 8h8m-4-4 4 4-4 4" />
  </svg>;
}

function WatchShare({ target, data, close }: { target: ExistingItem; data: MarketData; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const lists = target.kind === 'folder' ? data.lists.filter(list => list.folderId === target.item.id) :
    data.lists.filter(list => list.id === target.item.id);
  const shareText = (target.kind === 'folder' ? [target.item.name, ''] : []).concat(lists.map(list =>
    `${list.name}\n${list.symbols.join(', ')}`)).join('\n');
  return <div className="market-watch-editor" aria-label="Share">
    <textarea aria-label="Share content" readOnly value={shareText} onFocus={event => event.currentTarget.select()} />
    <div className="market-tools">
      <button type="button" onClick={async event => {
        const view = event.currentTarget.ownerDocument.defaultView ?? window;
        try { await view.navigator.clipboard.writeText(shareText); setCopied(true); }
        catch { setCopied(false); }
      }}>Copy</button>
      <button type="button" onClick={close}>Close</button>
    </div>
    {copied && <small role="status">Copied</small>}
  </div>;
}
