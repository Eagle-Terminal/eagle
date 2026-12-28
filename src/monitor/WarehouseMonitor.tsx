import { useEffect, useState } from 'react';
import { eagleFetch } from '../eagleFetch.ts';

type Metric = { purpose: string; count: number; samples: number; hits: number; joined: number; sqlite: number;
  stale: number; failed: number; external: number; p50: number; p75: number; p95: number; max: number };
type Inventory = { at: number; offset: number; dailyCurrent: number; complete: number; bars: number; instruments: number;
  targets: Record<string, string>; bases: Record<string, { current: number; series: number; bars: number }>;
  items: { symbol: string; group: string; first: number | null; last: number | null; missing: string[] }[] };
type Load = { id: string; state: string; startedAt: number; finishedAt: number | null; unresolved: number | null; pages: number };
type Review = { symbol: string; kind: string; at: number; cut: number; before_time: number };
export type Snapshot = {
  configured?: string; activity?: string; problem?: string | null; load?: Load | null; loadUnavailable?: boolean; reviews?: Review[]; unverified?: number;
  now: number; mode: string; environment: string; rows: Metric[]; inventory: Inventory | null;
  capacity: { level: string; bytes?: number; free?: number; percent?: number; volume?: number };
  growth: { daily: number | null; monthly: number; days: number } | null;
  traffic: { pages: number; pagesLastMinute: number; perMinute: number; totalPagesLastMinute: number; sharedLimit: number };
  runner?: { nextSession: Record<string, number | null>; lastResult?: { at: number; status: string; phase?: string } };
  progress?: { state: string; pages: number; etaMs: number | null; cooldownMs: number; remaining: number; held?: number; total: number;
    sessions: { market: string; session: string; lastAt: number; elapsedMs: number; instruments: number; remaining: number }[];
    byStatus: Record<string, number>; failed: { symbol: string; interval: string; phase: string; reason: string; attempts: number; nextAt: number }[] };
};

const labels: Record<string, string> = { production: 'Produção', staging: 'Preview', test: 'Testes', local: 'Local',
  unknown: 'Sem confirmação', off: 'Desligado', initial: 'Carga inicial', recurring: 'Recorrente', invalid: 'Inválido',
  working: 'Processando', waiting: 'Aguardando a próxima sessão', yielding: 'Cedendo a vez aos gráficos', suspended: 'Suspensa', failed: 'Parada por erro',
  complete: 'Concluída', active: 'Em andamento', interrupted: 'Interrompida', 'long-gap': 'lacuna longa', placeholders: 'velas sem negócio',
  normal: 'Normal', alert: 'Atenção', review: 'Rever retenção', suspend: 'Suspender cargas', running: 'Ativa',
  paused: 'Pausada', cancelled: 'Cancelada', head: 'Bloco inicial', range: 'Faixa', live: 'Sessão atual',
  quotes: 'Cotações', background: 'Antecipação', stored: 'Somente SQLite', stock: 'Bolsa', crypto: 'Cripto' };
// Codes of warehouseService.mjs. The charts do not depend on any of them.
const problems: Record<string, string> = {
  'mode-invalid': 'EAGLE_WAREHOUSE_MODE não é off, initial nem recurring.',
  'capacity-missing': 'A capacidade contratada (EAGLE_WAREHOUSE_VOLUME_MB) não foi informada.',
  'capacity-invalid': 'A capacidade contratada (EAGLE_WAREHOUSE_VOLUME_MB) não é um número válido.',
  'capacity-unread': 'A ocupação do volume não pôde ser lida.',
  'capacity-full': 'O volume passou de 85% de ocupação.',
  'pages-invalid': 'EAGLE_WAREHOUSE_PAGES_PER_MINUTE deve ficar entre 60 e 90.',
  'load-id-invalid': 'O identificador da carga (EAGLE_WAREHOUSE_LOAD_ID) é inválido.',
  'database-missing': 'O armazém exige um banco em arquivo.',
  'slots-insufficient': 'O armazém exige pelo menos duas consultas simultâneas.',
  'queue-unavailable': 'A fila do armazém não pôde ser aberta.',
  'load-unread': 'O registro da carga inicial não pôde ser lido.',
  'queue-unread': 'O andamento da fila não pôde ser lido.',
  'coverage-unread': 'As marcas de cobertura não puderam ser lidas.',
  'reviews-unread': 'As pendências de identidade não puderam ser lidas.',
  'growth-unread': 'As amostras de crescimento não puderam ser lidas.',
  'sqlite-11': 'O banco respondeu que há dados corrompidos. Verifique a integridade antes de qualquer carga.',
  'sqlite-13': 'O banco respondeu que o volume está cheio.',
  'sqlite-26': 'O arquivo do banco não foi reconhecido.',
};
// Only these activities say that the maintenance stopped; any other problem is of the diagnostics.
const stopped = (activity?: string) => activity === 'suspended' || activity === 'failed';
const label = (value: string) => labels[value] ?? value;
const number = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const mb = (value?: number | null) => value == null ? '—' : number(value / 1e6) + ' MB';
const stamp = (value?: number | null) => value ? new Date(value).toLocaleString('pt-BR', { timeZone: 'UTC' }) : '—';
const day = (value: number | null) => value == null ? '—' : new Date(value * 1000).toISOString().slice(0, 10);
const ratio = (count: number, total: number) => number(count) + ' / ' + number(total);
const rate = (count: number, total: number) => total ? number(100 * count / total) + '%' : '—';

export function SnapshotView({ data, page, change }: { data: Snapshot; page: number; change: (page: number) => void }) {
  const { capacity, growth, traffic, runner, progress, inventory, rows, load, problem, reviews = [], unverified = 0 } = data;
  const failures = (progress?.byStatus.exhausted ?? 0) + (progress?.byStatus.blocked ?? 0);
  return <>
    <p>Banco compartilhado entre ambientes · Horários em UTC · {stamp(data.now)}</p>
    <dl className="warehouseFacts">
      <div><dt>Ocupação · {label(capacity.level)}</dt>
        <dd>{capacity.percent == null ? '—' : number(capacity.percent) + '%'}</dd>
        <small>{mb(capacity.bytes)} em arquivos · {mb(capacity.free)} livres</small></div>
      <div><dt>Fechamentos em dia</dt><dd>{inventory ? ratio(inventory.dailyCurrent, inventory.instruments) : '—'}</dd>
        <small>{inventory ? number(inventory.bars) + ' velas nas bases planejadas' : 'Sem inventário'}</small></div>
      <div><dt>Modo configurado · {label(data.configured ?? data.mode)}</dt>
        <dd>{data.activity ? data.activity === 'off' ? 'Sem execução' : label(data.activity) : progress ? label(progress.state) : 'Sem execução'}</dd>
        <small>{progress ? ratio(progress.byStatus.done ?? 0, progress.total) + ' concluídas · ' + failures + ' bloqueadas ou esgotadas' : 'Atualização automática inativa'}</small></div>
      <div><dt>Páginas no último minuto</dt><dd>{ratio(traffic.totalPagesLastMinute, traffic.sharedLimit)}</dd>
        <small>Manutenção {ratio(traffic.pagesLastMinute, traffic.perMinute)}</small></div>
    </dl>
    {problem && <p className="warehouseWarning" role="status">{stopped(data.activity) ? 'Armazém suspenso: ' : 'Diagnóstico incompleto: '}{problems[problem] ?? 'erro interno (' + problem + ').'} Os gráficos continuam funcionando.</p>}
    {!problem && capacity.level !== 'normal' && <p className="warehouseWarning">{capacity.level === 'unknown'
      ? 'Capacidade sem confirmação. A manutenção exige medição válida.' : capacity.level === 'suspend'
        ? 'Cargas de manutenção suspensas acima de 85%.' : 'Verifique o crescimento e a retenção antes de ampliar as cargas.'}</p>}
    <p>Volume contratado {mb(capacity.volume)} · Variação diária {mb(growth?.daily)} · Projeção em 30 dias {mb(growth?.monthly)}
      {growth ? ' com base em ' + growth.days + ' dias' : ' · Aguardando amostras'}</p>
    <p>{data.loadUnavailable ? 'Carga inicial sem confirmação: o registro não pôde ser lido'
      : data.load === undefined ? 'Carga inicial não informada por esta versão do serviço' : load ? 'Carga inicial ' + load.id + ' · ' + label(load.state) + ' · Início ' + stamp(load.startedAt)
      + (load.finishedAt ? ' · Fim ' + stamp(load.finishedAt) : '') + ' · ' + number(load.pages) + ' páginas'
      + (load.unresolved ? ' · ' + number(load.unresolved) + ' tarefas sem solução' : '') : 'Carga inicial nunca executada'}</p>
    {unverified > 0 && <p>{number(unverified)} séries com cobertura noturna a confirmar na próxima manutenção</p>}
    {reviews.length > 0 && <details open><summary>Identidade a revisar · {number(reviews.length)}</summary>
      {reviews.map(item => <p key={item.symbol}>{item.symbol} · {label(item.kind)} · velas até {day(item.before_time)} podem ser de outro ativo
        {item.cut ? ' · histórico servido desde ' + day(item.at) : ' · histórico mantido, ampliação parada'}</p>)}
    </details>}
    {progress && <>
      <p>Na fila {number(progress.remaining)}{progress.held ? ' · Reservadas à carga inicial ' + number(progress.held) : ''} · Páginas registradas {number(progress.pages)} · Tempo restante {progress.etaMs == null ? '—' : Math.ceil(progress.etaMs / 60_000) + ' min'}
        {progress.cooldownMs > 0 && ' · Recuo de ' + Math.ceil(progress.cooldownMs / 1000) + ' s'}</p>
      {progress.sessions.map(run => <p key={run.market}>{label(run.market)} · Sessão {run.session} · {number(run.instruments)} instrumentos · {number(run.remaining)} tarefas restantes · Última transição {stamp(run.lastAt)} · Tempo decorrido {number(run.elapsedMs / 60_000)} min</p>)}
      {runner && <p>Próxima consolidação {Object.entries(runner.nextSession).map(([market, at]) => label(market) + ' ' + stamp(at)).join(' · ')}</p>}
      {progress.failed.length > 0 && <details><summary>Falhas e tentativas pendentes · até 50 registros</summary>
        {progress.failed.map((item, index) => <p key={index}>{item.symbol} {item.interval} · {item.phase} · {item.reason} · {item.attempts} tentativas · Próxima {stamp(item.nextAt)}</p>)}
      </details>}
    </>}
    <h2>Consultas do serviço · {label(data.environment)}</h2>
    <p>Totais desde o início do processo. Latências em ms das últimas 512 respostas por tipo. O relay e a pintura do navegador ficam fora da medição.</p>
    {!rows.length ? <p>Sem consultas registradas neste ambiente.</p> :
      <div className="warehouseScroll"><table><thead><tr>{['Tipo','Total','Memória','SQLite','Compartilhadas','Externas','Antigas','Falhas','Amostra','P50','P75','P95','Máx.'].map(title => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>{rows.map(row => {
          const series = row.purpose !== 'live' && row.purpose !== 'quotes';
          return <tr key={row.purpose}><th>{label(row.purpose)}</th><td>{number(row.count)}</td>
            <td>{series ? rate(row.hits, row.count) : '—'}</td><td>{series ? rate(row.sqlite, row.count) : '—'}</td>
            <td>{series ? row.joined : '—'}</td><td>{series ? row.external : '—'}</td><td>{series ? row.stale : '—'}</td>
            {[row.failed,row.samples,row.p50,row.p75,row.p95,row.max].map((v,i) => <td key={i}>{number(v)}</td>)}</tr>;
        })}</tbody></table></div>}
    {inventory && <>
      <h2>Cobertura recente · {ratio(inventory.complete, inventory.instruments)} instrumentos completos</h2>
      <p>Amostra de {stamp(inventory.at)} · Bolsa {inventory.targets.stock} · Cripto {inventory.targets.crypto}</p>
      <div className="warehouseScroll"><table><thead><tr><th>Base</th><th>Séries em dia</th><th>Incompletas</th><th>Velas</th></tr></thead>
        <tbody>{Object.entries(inventory.bases).map(([key,b]) => <tr key={key}><th>{key}</th><td>{ratio(b.current,b.series)}</td><td>{b.series-b.current}</td><td>{number(b.bars)}</td></tr>)}</tbody></table></div>
      <div className="warehousePages"><h2>Instrumentos · página {page+1}</h2>
        <button disabled={!page} onClick={() => change(page-1)}>Anterior</button>
        <button disabled={inventory.offset+inventory.items.length >= inventory.instruments} onClick={() => change(page+1)}>Próxima</button></div>
      <div className="warehouseScroll"><table><thead><tr><th>Ativo</th><th>Grupo</th><th>Primeiro diário</th><th>Último diário</th><th>Bases pendentes</th></tr></thead>
        <tbody>{inventory.items.map(item => <tr key={item.symbol}><th>{item.symbol}</th><td>{item.group}</td><td>{day(item.first)}</td><td>{day(item.last)}</td><td>{item.missing.join(', ') || 'Em dia'}</td></tr>)}</tbody></table></div>
    </>}
  </>;
}

export function WarehouseMonitor() {
  const [page, change] = useState(0);
  const [attempt, retry] = useState(0);
  const [snapshot, set] = useState<Snapshot>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail(false);
    void eagleFetch('/api/monitor', { headers: { 'X-Eagle-Warehouse-Page': String(page) },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) }).then(async response => {
      if (!response.ok) throw Error();
      const data: Snapshot = await response.json();
      if (!data.capacity || !data.traffic || !Array.isArray(data.rows)) throw Error();
      if (!controller.signal.aborted) set(data);
    }).catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [page,attempt]);
  return <section className="warehouseMonitor">
    <div className="warehousePages"><h1>Armazém de dados</h1>
      <button onClick={() => retry(value => value + 1)} disabled={!snapshot && !failed}>Atualizar</button></div>
    {failed ? <p role="alert">Diagnóstico indisponível. Verifique o acesso e o serviço de histórico.</p> :
      snapshot ? <SnapshotView data={snapshot} page={page} change={change}/> : <p role="status">Consultando o armazém…</p>}
  </section>;
}
