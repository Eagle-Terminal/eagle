import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Box, ChartColumnIncreasing, ChevronRight, Database, Gauge, Landmark,
  Layers, Link, List, Newspaper, RefreshCw, Scale, Search, ShieldCheck, TrendingUp } from 'lucide-react';
import { order, type Health, type SourceId } from './catalog.ts';
import { normalize, liveRows, splitLinks, worst, stamp, panelLabels, type MonitorRow, type MonitorSample } from './status.ts';
import { Dot, PanelSignal, ProviderSignal, SignalScope } from './SignalTooltip.tsx';

const marks = {
  stocks: Layers, crypto: Layers, assets: Box, news: Newspaper,
  fmp: Database, fmpResearch: Database, short: TrendingUp, close: TrendingUp,
  sec: Landmark, cot: Scale, fed: Landmark, ecb: Landmark, bea: ChartColumnIncreasing,
  aaii: ChartColumnIncreasing, fear: Gauge, dex: Link, auth: ShieldCheck, storage: Layers,
} satisfies Record<SourceId, typeof Layers>;

const terms: Record<Health, [string,string]> = {
  error: ['falha','falhas'], stale: ['atrasada','atrasadas'], partial: ['parcial','parciais'],
  unknown: ['a verificar','a verificar'], ok: ['operacional','operacionais'],
};
function ApiLine({row, expanded, toggle, query, limit, now}:{
  row: MonitorRow; expanded: boolean; toggle: () => void; query: string; limit: number; now:number;
}) {
  const {id, item, links} = row;
  const Mark = marks[id];
  const {visible, hidden} = splitLinks(links, expanded, query, limit);
  const indicator = worst(hidden);
  const hiddenLabel = hidden.map(c => c.name + ' · ' + (c.sample ? panelLabels[c.state] : 'Sem registro')).join('\n');
  return <div className={'apiLine' + (expanded ? ' isOpen' : '')}>
    <div className="apiGrid apiSummary">
      <button className="provider lineButton" aria-expanded={expanded} onClick={toggle} aria-controls={'detail-' + id}>
        <Mark className="sourceMark" aria-hidden="true"/>{item.name}
        <span className="onlyReader">, {item.data}</span>
      </button>
      <span className="feedName" title={item.data}>{item.data}</span>
      <span className="panelTags">
        {visible.map(link => <PanelSignal key={link.name} link={link} item={item} now={now}/>)}
        {hidden.length > 0 && <button className="linkTag hiddenTag" title={hiddenLabel} onClick={toggle}>
          <Dot state={indicator} empty={!hidden.some(link => link.state === indicator && link.sample)}/>+{hidden.length}
          <span className="onlyReader"> vínculos ocultos, pior estado {panelLabels[indicator]}</span>
        </button>}
      </span>
      <span className="lastRef" title="Horário da observação (UTC)">{stamp(item.last)}</span>
      <ProviderSignal item={item} now={now}/>
      <ChevronRight className="twist"/>
    </div>
    <div className="apiDetail" hidden={!expanded} id={'detail-' + id}>
      <span>{item.evidence}</span>
    </div>
  </div>;
}

export function ApiMonitor({samples, now, refreshing, reload, failed}: {
  samples: MonitorSample[]; now: number; refreshing: boolean; reload: () => void; failed: boolean;
}) {
  const rows = failed || !now ? [] : liveRows(samples,now);
  const table = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(3);
  useLayoutEffect(() => {
    if (!table.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setLimit(width < 620 ? 1 : width < 890 ? 2 : 3);
    });
    observer.observe(table.current);
    return () => observer.disconnect();
  }, []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Health | ''>('');
  const [expanded, setExpanded] = useState<Set<SourceId>>(new Set());
  const [reverse, setReverse] = useState(false);
  const q = normalize(query);
  const matches = rows.filter(r => r.search.includes(q) );
  const result = matches.filter(r => !filter || r.item.state === filter).sort((a,b) =>
    (reverse ? -1 : 1) * (order.indexOf(a.item.state) - order.indexOf(b.item.state)));
  const allOpen = result.length > 0 && result.every(r => expanded.has(r.id));
  const severitySort = reverse ? 'Mostrar falhas primeiro' : 'Mostrar falhas por último';
  function toggle(ids: SourceId[], open: boolean) {
    setExpanded(open ? new Set(ids) : new Set());
  }
  return <section className="apiMonitor">
    <div className="apiHeading">
      <h1>API Monitor</h1>
      <span aria-live="polite">{failed ? 'Sem dados atuais' : !now ? 'Aguardando dados' : 'Atualizado '+stamp(now)+' UTC'}</span>
      <button className="renew" onClick={reload} disabled={refreshing}><RefreshCw/>{refreshing ? 'Atualizando…' : 'Atualizar'}</button>
      <details className="keyHelp">
        <summary><List/>Legenda</summary>
        <div><strong>Como ler os sinais</strong>
          <p>Atualização a cada 15 s · Horários em UTC · Sinais dos painéis agrupados a cada 30 s.</p>
          <p>A API mostra a última resposta medida pelo Eagle. A bolinha indica se o painel recebeu dados utilizáveis. Os dois sinais são independentes.</p>
          <span><Dot state="ok"/>Operacional</span>
          <span><Dot state="expected"/>Atraso previsto e confirmado no painel</span>
          <span><Dot state="partial"/>Parcial</span>
          <span><Dot state="stale"/>Dados desatualizados</span>
          <span><Dot state="error"/>Falha</span>
          <span><Dot state="unknown"/>Sem confirmação recente</span>
          <span><Dot state="unknown" empty/>Sem registro</span>
          <p>Passe o mouse, use Tab ou toque no painel ou no status. Esc fecha os detalhes.</p>
          <p>Os filtros contam APIs. O +N mostra o pior estado dos painéis ocultos. Clique para expandir.</p>
        </div>
      </details>
    </div>
    {failed && <p role="alert">Monitor indisponível. Sem confirmação atual dos serviços. Tente atualizar novamente.</p>}
    <div className="apiToolbar">
      <div className="statusFilters" role="group" aria-label="Filtrar por estado da API">
        <button aria-pressed={!filter} onClick={() => setFilter('')}>Todas {matches.length}</button>
        {order.map(s => {
          const n = matches.filter(r => r.item.state === s).length;
          return <button key={s} onClick={() => setFilter(filter === s ? '' : s)} aria-pressed={s === filter}>
            <Dot state={s}/>{n} {terms[s][n === 1 ? 0 : 1]}
          </button>;
        })}
      </div>
      <div className="apiActions">
        <button className="allRows" disabled={!result.length} onClick={() => toggle(result.map(r => r.id), !allOpen)}>
          {allOpen ? 'Recolher todas' : 'Expandir todas'}
        </button>
        <label><Search/><input type="search" aria-label="Buscar API ou painel" placeholder="Buscar API ou painel"
          value={query} onChange={e => setQuery(e.target.value)}/></label>
      </div>
    </div>
    <div ref={table} className="apiTable" data-filtered={result.length < rows.length || undefined}>
      <div className="apiGrid apiColumns">
        <span>API</span><span>Dados</span><span>Painéis vinculados</span><span>Último sinal</span>
        <button title={severitySort} aria-label={severitySort} onClick={() => setReverse(!reverse)}>Status {reverse ? <ArrowUp/> : <ArrowDown/>}</button>
      </div>
      <SignalScope>
        {result.map(row => <ApiLine key={row.id} row={row} expanded={expanded.has(row.id)} now={now}
          query={q} limit={limit} toggle={() => toggle([row.id], !expanded.has(row.id))}/>)}
      </SignalScope>
      {!!rows.length && !result.length && <div className="empty">Nenhuma fonte com esses filtros. <button onClick={() => {setQuery(''); setFilter('');}}>Limpar filtros</button></div>}
    </div>
  </section>;
}
