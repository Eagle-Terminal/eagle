import { waitUntil } from '@vercel/functions';
import { catalog, researchSources, order, validPair, worse, MAX_DELIVERY_AGE_MS } from '../src/monitor/catalog.ts';
import { classifyResponse } from './monitorClassify.mjs';

const MAX_EVENTS = 96;
const ttl = 15_000;
const finite = n => Number.isSafeInteger(n) && n > 0;
const valid = value => value && typeof value === 'object' && !Array.isArray(value);
const states = new Set(order);
const eventKeys = new Set(['source','panel','state','ageMs','failureAgeMs']);
const boundedAge = n => Number.isSafeInteger(n) && n>=0 && n<=MAX_DELIVERY_AGE_MS;
const serverSources = new Set([...Object.keys(catalog), ...Object.values(researchSources)]);

// The browser can report only predeclared links. Source health, HTTP codes and
// timestamps belong exclusively to the server. Never store client-supplied text.
export function deliveries(body) {
  if (!valid(body) || Object.keys(body).length !== 1 || !Array.isArray(body.events) ||
      !body.events.length || body.events.length > MAX_EVENTS) return null;
  const unique = new Map();
  for (const event of body.events) {
    if (!valid(event) || Object.keys(event).some(key=>!eventKeys.has(key)) || typeof event.source !== 'string' ||
      typeof event.panel !== 'string' || !validPair(event.source,event.panel) || !states.has(event.state)) return null;
    const {source,panel,state,ageMs,failureAgeMs} = event;
    if ((ageMs!==undefined && !boundedAge(ageMs)) ||
        (failureAgeMs!==undefined && (!boundedAge(failureAgeMs) || ageMs===undefined || failureAgeMs<ageMs))) return null;
    const key = source + ':' + panel;
    const previous = unique.get(key);
    // Older clients can send repeated untimed observations. Timed clients
    // already reduce each link and must not supply contradictory ages.
    if (previous && (previous.ageMs!==undefined || ageMs!==undefined)) return null;
    const sample = {source,panel,origin:'panel',state: worse(previous?.state ?? 'ok', state)};
    if (ageMs!==undefined) sample.ageMs = ageMs;
    if (failureAgeMs!==undefined) sample.failureAgeMs = failureAgeMs;
    unique.set(key,sample);
  }
  return [...unique.values()];
}

export function createReporter(write, clock = Date.now, defer = waitUntil) {
  // One bounded slot per source in this process. Persist transitions immediately.
  const seen = new Map();
  const clients = new Map();
  function admit(id) {
    const now = clock();
    if (clients.get(id) > now) return false;
    if (clients.size >= 4096) clients.delete(clients.keys().next().value);
    clients.set(id,now+5000);
    return true;
  }
  function report(identity, observations, http, elapsed) {
    try {
      const now = clock();
      const batch = new Map();
      for (const {source,state,origin,dataAt,code} of observations) {
        if (!serverSources.has(source) || !states.has(state)) continue;
        const sample = {source, panel:'', state, origin:['upstream','cache'].includes(origin) ? origin : 'unknown',
          http: Number.isInteger(code) && code >= 100 && code <= 599 ? code : http,
          ms: Math.min(600000,Math.max(0, Math.round(elapsed)))};
        if (finite(dataAt) && dataAt <= now + 60_000) sample.dataAt = dataAt;
        const other = batch.get(source);
        if (!other || worse(other.state,state) === state) batch.set(source,sample);
      }
      const accepted = [];
      for (const sample of batch.values()) {
        const previous = seen.get(sample.source);
        if (previous && previous.until > now && previous.state === sample.state &&
            previous.http === sample.http && previous.origin === sample.origin) continue;
        accepted.push(sample);
        seen.set(sample.source,{...sample,until:now+ttl});
      }
      if (!accepted.length) return;
      const task = Promise.resolve().then(() => write(identity,accepted)).catch(() => {
        for (const item of accepted) seen.delete(item.source);
        console.warn('Eagle monitor unavailable');
      });
      defer(task);
    } catch { /* Telemetry must not interrupt a business request. */ }
  }
  function observe(req,res,identity) {
    const url = req.originalUrl?.startsWith('/api/') ? req.originalUrl : req.url;
    if (req.method !== 'GET' || !url?.startsWith('/api/') || url.startsWith('/api/monitor')) return;
    const started = performance.now();
    const end = res.end;
    res.end = function (body,...args) {
      res.end = end;
      const status = res.statusCode;
      const headers = res.getHeaders?.() ?? {};
      const stopped = req.aborted || res.destroyed;
      const result = end.call(this,body,...args);
      try {
        if (stopped || status === 401 || status === 403 || status === 400) return result;
        const now = clock();
        const classify = (url,status,body,headers) => {
          let data;
          if (body && body.length <= 6_000_000) {
            try { data = JSON.parse(body.toString()); } catch { /* malformed response */ }
          }
          return classifyResponse(url,status,data,headers,now);
        };
        // A stream of several answers lists them apart: each says what its own request would have said.
        const samples = (res.monitorAnswers
          ? res.monitorAnswers.flatMap(a => classify(a.url,a.status,a.body,Object.fromEntries(Object.entries(a.headers).map(([k,v]) => [k.toLowerCase(),v])))
            .map(sample => ({...sample,code:a.status})))
          : classify(url,status,body,headers))
          .filter(sample => sample.state !== 'unknown' || !url.startsWith('/api/metric-inputs'));
        // Only the route knows whether it served a fallback or exhausted its local budget.
        const outcome = headers['x-eagle-source-status'];
        for (const sample of samples) {
          const live = url.startsWith('/api/chart-live?') && res.monitorMarkets?.includes(sample.source);
          if (live && sample.state==='partial') sample.origin='upstream';
          if ((live || res.monitorFresh || outcome==='fresh') && sample.state==='ok' && sample.origin==='unknown') sample.origin='upstream';
          if (outcome === 'stale' && status === 200) Object.assign(sample, {state:'stale', origin:'cache'});
          if (outcome === 'failed' && status >= 500) Object.assign(sample, {state:'error', origin:'upstream'});
        }
        for (const metric of res.monitorProviders ?? []) {
          const index = samples.findIndex(s => s.source === metric.source);
          if (index >= 0) samples.splice(index,1);
          samples.push(metric);
        }
        report(identity,samples,status,performance.now()-started);
      } catch { /* A bad sample cannot fail the market response. */ }
      return result;
    };
  }
  return {admit,report,observe};
}
