import { researchRequest, parseResearch } from './fmpResearchRoute.mjs';
import { researchSources } from '../src/monitor/catalog.ts';
import { feeds, aaiiUrl, beaUrl, fearGreedUrl, aaiiSurveys, beaSchedule, fearGreedSeries, macroHeadlines } from './researchRoute.mjs';
import { easternCalendarDate, shiftCalendarDays } from '../src/dashboard/calendarDates.ts';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

const minute = 60_000, day = 1440 * minute;
const valid = value => { if (!value) throw new Error('Invalid sample'); };
const number = Number.isFinite;
const price = n => number(n) && n > 0;
const json = raw => JSON.parse(raw);
function dated(time, now, maxAge) {
  const dataAt = Date.parse(time);
  valid(dataAt > 0 && dataAt <= now + minute);
  return {dataAt, state:now-dataAt > maxAge ? 'stale' : 'ok'};
}

export function settledTradingDay(now) {
  // Grouped closes are available after 20:30 New York time, also on short days.
  const hour = new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
  let date = easternCalendarDate(new Date(now));
  if (hour.format(now) < '20:30') date = shiftCalendarDays(date,-1);
  while (usRegularClose(date)===null || new Date(date).getUTCDay()%6===0) date=shiftCalendarDays(date,-1);
  return date;
}

// Fixed URLs and symbols only. Each probe issues at most one external request. Never return
// response text, credentials, exception messages or request URLs to logs or to the monitor.
export function createProbes(env, {fetch = globalThis.fetch, now = Date.now, database} = {}) {
  const probes = {};
  function add(id, url, parse, headers = {}) {
    probes[id] = async () => {
      let response;
      try {
        const at = now();
        response = await fetch(typeof url==='function' ? url(at) : url, {
          headers, redirect:'error', signal:AbortSignal.timeout(9000), cache:'no-store',
        });
        if (!response.ok) {
          const retry = response.headers.get('retry-after');
          const seconds = /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry)-at)/1000;
          await response.body?.cancel();
          return {state:'error',http:response.status,...(response.status===429 ?
            {retryMinutes:number(seconds) ? Math.min(1440,Math.max(15,Math.ceil(seconds/60))) : 15} : {})};
        }
        const body = await response.text();
        valid(body && body.length<=12_000_000);
        return {http:response.status,state:'ok',...parse(body,at)};
      } catch {
        return {state:'error',http:response?.status};
      }
    };
  }
  const key = env.ALPACA_API_KEY_ID;
  if (key && env.ALPACA_API_SECRET) {
    const headers = {'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':env.ALPACA_API_SECRET};
    add('stocks', at => {
      const end = at - 16*minute;
      return 'https://data.alpaca.markets/v2/stocks/AAPL/bars?feed=sip&timeframe=1Min&limit=1&sort=desc&start='+
        new Date(end-7*day).toISOString()+'&end='+new Date(end).toISOString();
    }, (raw,at) => {
      const data=json(raw), bar=data.bars?.[0];
      valid(data.symbol==='AAPL' && price(bar?.c) && number(bar.v));
      const delayed = new Date(at-17*minute);
      const date = easternCalendarDate(delayed);
      const time = new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(delayed);
      const [h,m] = time.split(':').map(Number);
      const inSession = h*60+m>=570 && h*60+m<(usRegularClose(date)??0);
      return dated(bar.t,at,inSession ? 21*minute : 7*day);
    },headers);
    add('assets','https://'+(key.startsWith('PK')?'paper-api':'api')+'.alpaca.markets/v2/assets/AAPL',raw=>{
      const asset=json(raw);
      valid(asset.symbol==='AAPL' && asset.name && asset.status==='active');
    },headers);
    add('news','https://data.alpaca.markets/v1beta1/news?limit=1&sort=desc&include_content=false',(raw,at)=>{
      const item=json(raw).news?.[0];
      valid(item?.headline?.trim());
      return dated(item.created_at,at,7*day);
    },headers);
  }
  add('crypto',at=>'https://data.alpaca.markets/v1beta3/crypto/us/bars?symbols=BTC%2FUSD&timeframe=1Min&limit=1&sort=desc&start='+new Date(at-15*minute).toISOString(),
    (raw,at)=>{
      const bar=json(raw).bars?.['BTC/USD']?.[0];
      valid(price(bar?.c) && number(bar.v));
      return dated(bar.t,at,5*minute);
    });
  if (env.FMP_API_KEY) {
    const fmp = path => 'https://financialmodelingprep.com/stable/'+path+'&apikey='+encodeURIComponent(env.FMP_API_KEY);
    add('fmp', fmp('income-statement?symbol=AAPL&period=quarter&limit=1'), (raw,at)=>{
      const row=json(raw)[0];
      valid(row?.symbol==='AAPL' && number(row.revenue));
      return dated(row.date,at,180*day);
    });
    for (const [feed,id] of Object.entries(researchSources)) {
      add(id, at=>researchRequest(feed,env.FMP_API_KEY,new Date(at)).url, (raw,at)=>{
        const rows=json(raw);
        valid(Array.isArray(rows));
        const parsed=parseResearch(feed,rows);
        if (!parsed.length) return {state:'partial'};
        if (feed==='ratings') return dated(parsed.map(row=>row.date).sort().at(-1),at,7*day);
        return {};
      });
    }
  }
  if (env.MASSIVE_API_KEY) {
    const headers={Authorization:'Bearer '+env.MASSIVE_API_KEY};
    add('short','https://api.massive.com/stocks/v1/short-interest?ticker=AAPL&limit=1&sort=settlement_date.desc',(raw,at)=>{
      const row=json(raw).results?.[0];
      valid(row?.ticker==='AAPL' && number(row.short_interest));
      return dated(row.settlement_date,at,45*day);
    },headers);
    add('close',at=>'https://api.massive.com/v2/aggs/grouped/locale/us/market/stocks/'+settledTradingDay(at)+'?adjusted=true&include_otc=false',(raw,at)=>{
      const row=json(raw).results?.find(r=>r.T==='AAPL');
      valid(price(row?.c) && number(row.v));
      return dated(new Date(row.t).toISOString(),at,7*day);
    },headers);
  }
  if (env.SEC_EDGAR_USER_AGENT) {
    add('sec','https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json',(raw,at)=>{
      const data=json(raw);
      const rows=data.facts?.['us-gaap']?.Assets?.units?.USD;
      valid(Number(data.cik)===320193 && Array.isArray(rows) && rows.length);
      return dated(rows.filter(r=>number(r.val)).map(r=>r.filed).sort().at(-1),at,180*day);
    },{'User-Agent':env.SEC_EDGAR_USER_AGENT,Accept:'application/json'});
  }
  add('fear',fearGreedUrl,(raw,at)=>{
    const series=fearGreedSeries(json(raw)).slice(-400);
    const sample=dated(series.at(-1).date,at,7*day);
    return sample.state==='ok' ? {...sample,series} : sample;
  });
  add('aaii',aaiiUrl,(raw,at)=>dated(aaiiSurveys(raw,new Date(at)).at(-1).date,at,21*day));
  add('bea',beaUrl,(raw,at)=>valid(beaSchedule(json(raw)).some(e=>e.time>=at-30*day)));
  for (const [i,id] of ['fed','ecb'].entries()) {
    add(id,feeds[i].url,(raw,at)=>{
      const dates=macroHeadlines(raw,feeds[i]).map(item=>item.at).sort();
      return dated(dates.at(-1),at,45*day);
    });
  }
  add('cot','https://publicreporting.cftc.gov/resource/6dca-aqww.json?$order=report_date_as_yyyy_mm_dd%20DESC&$limit=1',(raw,at)=>{
    const row=json(raw)[0];
    valid(row?.cftc_contract_market_code && row.comm_positions_long_all!=null);
    return dated(row.report_date_as_yyyy_mm_dd.slice(0,10),at,21*day);
  });
  add('dex','https://api.geckoterminal.com/api/v2/networks/eth/pools/0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640/trades',(raw,at)=>{
    const trade=json(raw).data?.[0]?.attributes;
    valid(trade?.tx_hash && price(Number(trade.volume_in_usd)));
    return dated(trade.block_timestamp,at,30*minute);
  });
  if (/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(env.VITE_EAGLE_SUPABASE_URL) && env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY) {
    add('auth',new URL('/auth/v1/settings',env.VITE_EAGLE_SUPABASE_URL),raw=>valid(typeof json(raw).disable_signup==='boolean'),
      {apikey:env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY});
  }
  // Storage in Eagle is workspace persistence in Postgres, not an object-storage bucket.
  if (database) probes.storage = async () => {
    const {rows}=await database.query('select 1 as alive');
    return {state:rows[0]?.alive===1?'ok':'error'};
  };
  return probes;
}
