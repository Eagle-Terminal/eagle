import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Box, ChartColumnIncreasing, ChevronRight, Database, Gauge, Landmark,
  Layers, Link, Newspaper, Scale, ShieldCheck, TrendingUp } from 'lucide-react';
import { order, type Health, type SourceId, type Sample } from './catalog.ts';
import { healthLabel, normalize, liveRows, splitLinks, worst, stamp, type Consumer } from './status.ts';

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
function Dot({state}: {state: Health}) {
  return <i aria-hidden="true" className={'healthDot health-' + state}/>;
}
function Tag({link}: {link: Consumer}) {
  const title = link.name + ' · ' + healthLabel[link.state] + '\n' + link.detail;
  return <span className="linkTag" title={title}>
    <Dot state={link.state}/><span className="tagName">{link.name}</span><span className="onlyReader">, {healthLabel[link.state]}. </span>
  </span>;
}
type Row = ReturnType<typeof liveRows>[number];
function ApiLine({row, expanded, toggle, query, limit}:{
  row: Row; expanded: boolean; toggle: () => void; query: string; limit: number;
}) {
  const {id, item, links} = row;
  const Mark = marks[id];
  const {visible, hidden} = splitLinks(links, expanded, query, limit);
  const indicator = worst(hidden);
  const hiddenLabel = hidden.map(c => c.name + ' · ' + healthLabel[c.state]).join('\n');
  return <div className={'apiLine' + (expanded ? ' isOpen' : '')}>
    <button className="apiGrid lineButton" aria-expanded={expanded} onClick={toggle} aria-controls={'detail-' + id}>
      <span className="provider"><Mark className="sourceMark" aria-hidden="true"/>{item.name}</span>
      <span className="feedName" title={item.data}>{item.data}</span>
      <span className="panelTags">
        {visible.map(link => <Tag key={link.name} link={link}/>)}
        {hidden.length > 0 && <span className="linkTag hiddenTag" title={hiddenLabel}>
          <Dot state={indicator}/>+{hidden.length}
          <span className="onlyReader"> vínculos ocultos, pior estado {healthLabel[indicator]}</span>
        </span>}
      </span>
      <span className="lastRef" title="Horário da observação (UTC)">{stamp(item.last)}</span>
      <span className={'sourceHealth health-' + item.state} title={item.evidence}><Dot state={item.state}/>{healthLabel[item.state]}</span>
      <ChevronRight className="twist"/>
    </button>
    <div className="apiDetail" hidden={!expanded} id={'detail-' + id}>
      <span>{item.evidence}</span>
    </div>
  </div>;
}

export function ApiMonitor({samples, now, refreshing, reload, failed}: {
  samples: Sample[]; now: number; refreshing: boolean; reload: () => void; failed: boolean;
}) {
  const rows = liveRows(samples,now);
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
      <span aria-live="polite">{!now ? 'Aguardando dados' : 'Atualizado '+stamp(now)+' UTC'}</span>
      <button className="renew" onClick={reload} disabled={refreshing}>{refreshing ? 'Atualizando…' : 'Atualizar'}</button>
      <details className="keyHelp">
        <summary>Legenda</summary>
        <div><strong>Como ler os sinais</strong>
          <p>Atualização a cada 15 s · Horários em UTC · Sinais dos painéis agrupados a cada 30 s.</p>
          <p>A API mostra a última resposta medida pelo Eagle. A bolinha indica se o painel recebeu dados utilizáveis. Os dois sinais são independentes.</p>
          <p>O +N mostra o pior estado entre os vínculos ocultos. Abra a linha para identificá-los.</p>
          {order.map(s => <span key={s}><Dot state={s}/>{healthLabel[s]}</span>)}
          <p>O estado da API usa respostas do Eagle e verificações automáticas. As etiquetas mostram apenas entregas aos painéis em uso. Sem sinal recente, o estado volta a verificar. Expanda a linha para ver a origem.</p>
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
        <label><input type="search" aria-label="Buscar API ou painel" placeholder="Buscar API ou painel"
          value={query} onChange={e => setQuery(e.target.value)}/></label>
      </div>
    </div>
    <div ref={table} className="apiTable" data-filtered={result.length < rows.length || undefined}>
      <div className="apiGrid apiColumns">
        <span>API</span><span>Dados</span><span>Painéis vinculados</span><span>Último sinal</span>
        <button title={severitySort} aria-label={severitySort} onClick={() => setReverse(!reverse)}>Status {reverse ? <ArrowUp/> : <ArrowDown/>}</button>
      </div>
      {result.map(row => <ApiLine key={row.id} row={row} expanded={expanded.has(row.id)}
        query={q} limit={limit} toggle={() => toggle([row.id], !expanded.has(row.id))}/>)}
      {!result.length && <div className="empty">Nenhuma fonte com esses filtros. <button onClick={() => {setQuery(''); setFilter('');}}>Limpar filtros</button></div>}
    </div>
  </section>;
}
