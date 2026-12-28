import { useEffect, useState } from 'react';
import { eagleFetch } from '../eagleFetch.ts';

type Metric = { purpose: string; count: number; samples: number; hits: number; joined: number; sqlite: number;
  stale: number; failed: number; external: number; p50: number; p75: number; p95: number; max: number };
type Inventory = { at: number; offset: number; dailyCurrent: number; complete: number; bars: number; instruments: number;
  targets: Record<string, string>; bases: Record<string, { current: number; series: number; bars: number }>;
  items: { symbol: string; group: string; first: number | null; last: number | null; missing: string[] }[] };
type Snapshot = {
  now: number; mode: string; environment: string; rows: Metric[]; inventory: Inventory | null;
  capacity: { level: string; bytes?: number; free?: number; percent?: number; volume?: number };
  growth: { daily: number | null; monthly: number; days: number } | null;
  traffic: { pages: number; pagesLastMinute: number; perMinute: number; totalPagesLastMinute: number; sharedLimit: number };
  runner?: { nextSession: Record<string, number | null>; lastResult?: { at: number; status: string; phase?: string } };
  progress?: { state: string; pages: number; etaMs: number | null; cooldownMs: number; remaining: number; total: number;
    sessions: { market: string; session: string; lastAt: number; elapsedMs: number; instruments: number; remaining: number }[];
    byStatus: Record<string, number>; failed: { symbol: string; interval: string; phase: string; reason: string; attempts: number; nextAt: number }[] };
};

const labels: Record<string, string> = { production: 'Produção', staging: 'Preview', test: 'Testes', local: 'Local',
  unknown: 'Sem confirmação', off: 'Desligada', initial: 'Inicial e recorrente', recurring: 'Recorrente',
  normal: 'Normal', alert: 'Atenção', review: 'Rever retenção', suspend: 'Suspender cargas', running: 'Ativa',
  paused: 'Pausada', cancelled: 'Cancelada', head: 'Bloco inicial', range: 'Faixa', live: 'Sessão atual',
  quotes: 'Cotações', background: 'Antecipação', stored: 'Somente SQLite', stock: 'Bolsa', crypto: 'Cripto' };
const label = (value: string) => labels[value] ?? value;
const number = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const mb = (value?: number | null) => value == null ? '—' : number(value / 1e6) + ' MB';
const stamp = (value?: number | null) => value ? new Date(value).toLocaleString('pt-BR', { timeZone: 'UTC' }) : '—';
const day = (value: number | null) => value == null ? '—' : new Date(value * 1000).toISOString().slice(0, 10);
const ratio = (count: number, total: number) => number(count) + ' / ' + number(total);
const rate = (count: number, total: number) => total ? number(100 * count / total) + '%' : '—';

function SnapshotView({ data, page, change }: { data: Snapshot; page: number; change: (page: number) => void }) {
  const { capacity, growth, traffic, runner, progress, inventory, rows } = data;
  const failures = (progress?.byStatus.exhausted ?? 0) + (progress?.byStatus.blocked ?? 0);
  return <>
    <p>Banco compartilhado entre ambientes · Horários em UTC · {stamp(data.now)}</p>
    <dl className="warehouseFacts">
      <div><dt>Ocupação · {label(capacity.level)}</dt>
        <dd>{capacity.percent == null ? '—' : number(capacity.percent) + '%'}</dd>
        <small>{mb(capacity.bytes)} em arquivos · {mb(capacity.free)} livres</small></div>
      <div><dt>Fechamentos em dia</dt><dd>{inventory ? ratio(inventory.dailyCurrent, inventory.instruments) : '—'}</dd>
        <small>{inventory ? number(inventory.bars) + ' velas nas bases planejadas' : 'Sem inventário'}</small></div>
      <div><dt>Manutenção · {label(data.mode)}</dt>
        <dd>{progress ? label(progress.state) : 'Sem execução'}</dd>
        <small>{progress ? ratio(progress.byStatus.done ?? 0, progress.total) + ' concluídas · ' + failures + ' bloqueadas ou esgotadas' : 'Atualização automática inativa'}</small></div>
      <div><dt>Páginas no último minuto</dt><dd>{ratio(traffic.totalPagesLastMinute, traffic.sharedLimit)}</dd>
        <small>Manutenção {ratio(traffic.pagesLastMinute, traffic.perMinute)}</small></div>
    </dl>
    {capacity.level !== 'normal' && <p className="warehouseWarning">{capacity.level === 'unknown'
      ? 'Capacidade sem confirmação. A manutenção exige medição válida.' : capacity.level === 'suspend'
        ? 'Cargas de manutenção suspensas acima de 85%.' : 'Verifique o crescimento e a retenção antes de ampliar as cargas.'}</p>}
    <p>Volume contratado {mb(capacity.volume)} · Variação diária {mb(growth?.daily)} · Projeção em 30 dias {mb(growth?.monthly)}
      {growth ? ' com base em ' + growth.days + ' dias' : ' · Aguardando amostras'}</p>
    {progress && <>
      <p>Na fila {number(progress.remaining)} · Páginas registradas {number(progress.pages)} · Tempo restante {progress.etaMs == null ? '—' : Math.ceil(progress.etaMs / 60_000) + ' min'}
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
