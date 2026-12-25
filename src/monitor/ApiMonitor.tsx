import { useState } from 'react';
import { ArrowDown, ArrowUp, ChartNoAxesCombined, ChevronRight,
  ChevronsDown, ChevronsUp, CircleHelp, FileChartColumn, Globe, Landmark, Search, ShieldCheck,
  TrendingUp, Waves } from 'lucide-react';
import { order, type Health, type SourceId, type Sample } from './catalog.ts';
import { healthLabel, normalize, liveRows, splitLinks, worst, stamp, type Consumer } from './status.ts';


function Mark({id}: {id: SourceId}) {
  if (['stocks','crypto','news','assets'].includes(id)) {
    return <svg className="alpacaMark" viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <path d="M3 21V10c0-2 2-3 4-3h5l2-4 2-2 .5 3 2-2v4l3 2-1 3-4-.5V21h-3l-.9-6H7L6 21Z"/>
    </svg>;
  }
  if (id === 'fmp' || id === 'fmpResearch') {
    return <svg viewBox="0 0 24 24" stroke="none"><path fill="#2097ff" d="M2 14h5v8H2zM9 8h5v14H9zM16 2h5v20h-5z"/></svg>;
  }
  if (id === 'storage' || id === 'auth') {
    return <svg viewBox="0 0 24 24" stroke="none"><path fill="#45dc9d" d="M13 1 1 14h10v9l12-14H13z"/></svg>;
  }
  if (id === 'short' || id === 'close') {
    return <svg viewBox="0 0 24 24" stroke="none"><path fill="#b486fe" d="M0 19 6 4h3l3 7 3-7h3l6 15h-5l-3-7-3 7h-2l-3-7-3 7z"/></svg>;
  }
  if (id === 'aaii') return <b className="aaiiMark">AAII</b>;
  const Icon = id === 'sec' ? ShieldCheck : id === 'dex' ? Waves : id === 'ecb' ? Globe
    : id === 'bea' ? ChartNoAxesCombined : id === 'fear' ? TrendingUp : id === 'cot' ? FileChartColumn : Landmark;
  return <Icon/>;
}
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
    <Dot state={link.state}/>{link.name}<span className="onlyReader">, {healthLabel[link.state]}. </span>
  </span>;
}
type Row = ReturnType<typeof liveRows>[number];
function ApiLine({row, expanded, toggle, query}:{
  row: Row; expanded: boolean; toggle: () => void; query: string;
}) {
  const {id, item, links} = row;
  const {visible, hidden} = splitLinks(links, expanded, query);
  const indicator = worst(hidden);
  const hiddenLabel = hidden.map(c => c.name + ' · ' + healthLabel[c.state]).join('\n');
  return <div className={'apiLine' + (expanded ? ' isOpen' : '')}>
    <button className="apiGrid lineButton" aria-expanded={expanded} onClick={toggle} aria-controls={'detail-' + id}>
      <span className="provider"><span className={'sourceMark mark-' + id} aria-hidden="true"><Mark id={id}/></span>{item.name}</span>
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
    setExpanded(old => {
      const next = new Set(old);
      for (const id of ids) {
        if (open) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  return <section className="apiMonitor">
    <div className="apiHeading">
      <h1>Monitor de APIs</h1>
      <span aria-live="polite">{!now ? 'Aguardando dados' : 'Atualizado '+stamp(now)+' UTC'}</span>
      <button className="renew" onClick={reload} disabled={refreshing}>{refreshing ? 'Atualizando…' : 'Atualizar'}</button>
      <details className="keyHelp">
        <summary><CircleHelp/>Legenda</summary>
        <div><strong>Como ler os sinais</strong>
          <p>A API mostra a última resposta medida pelo Eagle. A bolinha indica se o painel recebeu dados utilizáveis. Os dois sinais são independentes.</p>
          <p>O +N mostra o pior estado entre os vínculos ocultos. Abra a linha para identificá-los.</p>
          {order.map(s => <span key={s}><Dot state={s}/>{healthLabel[s]}</span>)}
          <p>Sem uso recente, o estado volta a verificar. Uma resposta apenas do cache conta como parcial. Passe o mouse na etiqueta para ver o horário.</p>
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
          {allOpen ? <ChevronsUp/> : <ChevronsDown/>}{allOpen ? 'Recolher todas' : 'Expandir todas'}
        </button>
        <label><Search/><input type="search" aria-label="Buscar API ou painel" placeholder="Buscar API ou painel"
          value={query} onChange={e => setQuery(e.target.value)}/></label>
      </div>
    </div>
    <div className="apiTable">
      <div className="apiGrid apiColumns">
        <span>API</span><span>Dados</span><span>Painéis vinculados</span><span>Último sinal</span>
        <button title={severitySort} aria-label={severitySort} onClick={() => setReverse(!reverse)}>Status {reverse ? <ArrowUp/> : <ArrowDown/>}</button>
      </div>
      {result.map(row => <ApiLine key={row.id} row={row} expanded={expanded.has(row.id)}
        query={q} toggle={() => toggle([row.id], !expanded.has(row.id))}/>)}
      {!result.length && <div className="empty">Nenhuma fonte com esses filtros. <button onClick={() => {setQuery(''); setFilter('');}}>Limpar filtros</button></div>}
    </div>
    <p className="apiFoot">Atualização a cada 15 s · Horários em UTC · Sinais dos painéis agrupados a cada 30 s.</p>
  </section>;
}
