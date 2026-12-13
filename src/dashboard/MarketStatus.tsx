import { useEffect, useMemo, useState } from 'react';
import {
  MARKET_PLACES, MARKET_REGIONS, countdown, defaultMarketStatus, marketCalendarGap, marketPlaceOf, marketStatus,
} from './marketHours.ts';
import type { MarketSession, MarketState, MarketPlace, MarketStatusSettings } from './marketHours.ts';

/** O que a contagem está esperando, dito na voz de quem olha o pregão. */
const waiting = (state: MarketState) => state === 'open' ? 'closes in'
  : state === 'break' ? 'back in'
  : state === 'pre' ? 'opens in'
  : state === 'after' ? 'after hours end in'
  : 'opens in';

/**
 * A barra do dia: cada pedaço de pregão vira um bloco, o intervalo do almoço vira o
 * buraco entre eles, e o que já passou vai preenchendo. Fechada, a barra mostra o dia
 * inteiro à frente ou o dia inteiro cumprido, que é a leitura de relance.
 */
function DayBar({ sessions, local }: { sessions: MarketSession[]; local: number }) {
  if (!sessions.length) return <span className="market-status-run" aria-hidden="true" />;
  const from = sessions[0].from;
  const span = Math.max(1, sessions[sessions.length - 1].to - from);
  return <span className="market-status-run" aria-hidden="true">
    {sessions.map(session => {
      const width = (session.to - session.from) / span * 100;
      const part = Math.max(0, Math.min(1, (local - session.from) / (session.to - session.from)));
      return <i key={session.from} style={{ left: `${(session.from - from) / span * 100}%`, width: `${width}%` }}>
        <b style={{ width: `${part * 100}%` }} data-live={part > 0 && part < 1 || undefined} />
      </i>;
    })}
  </span>;
}

/** Um relógio que anda: o painel inteiro depende da hora, então ela é estado. */
function useNow(every: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

const chosen = (settings: MarketStatusSettings) =>
  MARKET_PLACES.filter(place => settings.places.includes(place.id));

/** No cabeçalho, só o placar: quantas das escolhidas estão abertas agora. */
export function MarketStatusMarker({ settings = defaultMarketStatus }: { settings?: MarketStatusSettings }) {
  const now = useNow(15000);
  const places = chosen(settings);
  const open = places.filter(place => marketStatus(place, now).state === 'open').length;
  if (!places.length) return <small className="seasonality-source">No markets picked</small>;
  return <small className="market-status-count" data-on={open > 0 || undefined}>
    {open} of {places.length} open
  </small>;
}

/** Nos ajustes, a lista inteira por região, para a pessoa marcar as que quer. */
export function MarketStatusSettings({ settings = defaultMarketStatus, onSettings }: {
  settings?: MarketStatusSettings;
  onSettings: (settings: MarketStatusSettings) => void;
}) {
  const toggle = (place: MarketPlace) => onSettings({
    ...settings,
    places: settings.places.includes(place.id)
      ? settings.places.filter(id => id !== place.id)
      : MARKET_PLACES.filter(item => item.id === place.id || settings.places.includes(item.id)).map(item => item.id),
  });
  return <section className="grot-settings market-status-settings" aria-label="Market status settings">
    {MARKET_REGIONS.map(region => <div key={region}>
      <strong>{region}</strong>
      {MARKET_PLACES.filter(place => place.region === region).map(place => <label key={place.id}
        className="grot-settings-check">
        <input type="checkbox" checked={settings.places.includes(place.id)} onChange={() => toggle(place)} />
        {place.name} <small>{marketCalendarGap(place)
          ? `${place.venue} · fixed-date holidays only` : place.venue}</small>
      </label>)}
    </div>)}
  </section>;
}

export function MarketStatusBoard({ settings = defaultMarketStatus }: { settings?: MarketStatusSettings }) {
  const now = useNow(1000);
  const places = chosen(settings);
  const rows = useMemo(() => places.map(place => ({ place, status: marketStatus(place, now) })),
    [places, now]);
  const mine = useMemo(() => new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }),
    []);

  if (!places.length) {
    return <p className="news-empty" role="status">No markets yet. Pick them in the panel options.</p>;
  }
  const open = rows.filter(row => row.status.state === 'open').length;
  return <section className="market-status" aria-label="Market status">
    <ul className="market-status-list">
      {rows.map(({ place, status }) => <li key={place.id} data-state={status.state}
        data-holiday={status.holiday ? status.holiday.half ? 'half' : 'full' : undefined}>
        <span className="market-status-dot" aria-hidden="true" />
        <span className="market-status-name">
          <b>{place.name}</b>
          {/* No dia de feriado o nome dele vale mais do que a sigla da praça. */}
          <small title={place.venue}>
            {status.holiday ? `${status.holiday.name}${status.holiday.half ? ' · half day' : ''}` : place.venue}
          </small>
        </span>
        <span className="market-status-left">
          {place.always ? '24/7'
            : status.minutes === undefined ? '—'
            : `${waiting(status.state)} ${countdown(status.minutes)}`}
        </span>
        <DayBar sessions={status.sessions} local={status.local} />
      </li>)}
    </ul>
    <p className="market-status-foot">
      <span><b>{open}</b> of {places.length} open</span>
      <time dateTime={mine.format(now)}>your time {mine.format(now)}</time>
    </p>
  </section>;
}

export const marketStatusPlaces = (settings: MarketStatusSettings = defaultMarketStatus) =>
  settings.places.map(marketPlaceOf).filter(Boolean);
