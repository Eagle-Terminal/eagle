import { eagleFetch } from './eagleFetch.ts';

// Explicit staging diagnostic. Identical read-only requests via the authenticated
// market route. The control bypasses the relay but never the normal access gate.
export function installComparison() {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;top:48px;right:4px;z-index:2147483645;background:#071827;color:#a8e8ff;font:12px monospace;padding:6px;max-height:62vh;overflow:auto';
  const button = document.createElement('button');
  button.textContent = 'Compare 5m history';
  button.style.color = 'inherit';
  const rows = document.createElement('pre');
  rows.setAttribute('aria-label', 'History comparison');
  panel.append(button, rows);
  document.body.append(panel);
  const write = (line: string) => { rows.textContent += line + '\n'; };
  button.onclick = async () => {
    button.disabled = true;
    rows.textContent = '';
    write('ms    run  path   jwt iam remote read service  headers body parse total bars match enc bytes');
    try {
      for (const ticker of ['NVDA', 'AMD', 'AAPL']) {
        let control: string | undefined;
        // First normal request primes an empty instance. Alternate order next.
        for (const kind of ['prime','direct','packed','standard','normal','normal','standard','packed','direct'] as const) {
          if (document.hidden || !panel.isConnected) throw new Error();
          const start = performance.now();
          const res = await eagleFetch('/api/chart-history?symbol=' + ticker + '&interval=5m', {
            headers: {
              ...(kind === 'direct' || kind === 'packed' ? { 'X-Eagle-Origin': '1' } : {}),
              ...(kind === 'direct' || kind === 'standard' ? { 'X-Eagle-Standard': '1' } : {}),
            },
            signal: AbortSignal.timeout(12000),
          });
          const headers = performance.now();
          if (!res.ok) { write('HTTP ' + res.status); throw new Error(); }
          const raw = await res.text();
          const body = performance.now();
          const data = JSON.parse(raw);
          const end = performance.now();
          if (data.symbol !== ticker || data.interval !== '5m' || !data.bars?.length) throw new Error();
          const parts = (res.headers.get('Server-Timing') ?? '').split(',').map(p => p.trim());
          const ms = (name: string) => parts.find(p => p.startsWith(name + ';dur='))?.split('=')[1] ?? '-';
          const path = ms('relay') !== '-' ? 'relay' : ms('remote') !== '-' ? 'origin' : '?';
          const equal = control === undefined ? '-' : control === raw ? 'yes' : 'NO';
          control ??= raw;
          write([ticker,kind,path,ms('claims'),ms('iam'),ms('remote'),ms('read'),ms('total'),
            Math.round(headers-start),Math.round(body-headers),Math.round(end-body),
            Math.round(end-start),data.bars.length,equal,res.headers.get('content-encoding') ?? 'none',
            res.headers.get('content-length') ?? (performance.getEntriesByName(res.url).at(-1) as PerformanceResourceTiming | undefined)?.encodedBodySize ?? '-'].join(' '));
          if (equal === 'NO') throw new Error();
        }
      }
      write('Done');
    } catch { write('Stopped'); }
    finally { button.disabled = false; }
  };
}
