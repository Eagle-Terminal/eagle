import { eagleFetch } from '../eagleFetch.ts';

/** Series asked in one request, at most what the proxy accepts. */
export const HEADS_PER_REQUEST = 25;
// Set once the server refuses the batch: this page goes on with a request per series.
let unsupported = false;

type Waiting = { resolve: (response: Response) => void; reject: (error: unknown) => void; signal: AbortSignal };
export type HeadBatch = { get: (symbol: string, signal: AbortSignal) => Promise<Response> };

const single = (symbol: string, interval: string, signal: AbortSignal) =>
  eagleFetch('/api/chart-history?' + new URLSearchParams({ symbol, interval }), { signal });

/**
 * The newest bars of several series in one request. Each series gets, as soon as its line arrives, the response its own
 * request would have had; its signal only withdraws that series, and the request goes once nobody waits for any of them.
 * A server without the batch, or an answer that ends before a series, turns into the series' own request.
 */
export function headBatch(symbols: readonly string[], interval: string): HeadBatch {
  if (unsupported || symbols.length < 2) return { get: (symbol, signal) => single(symbol, interval, signal) };
  const waiting = new Map<string, Waiting>();
  const cancel = new AbortController();
  const take = (symbol: string) => { const item = waiting.get(symbol); waiting.delete(symbol); return item; };
  // What the batch did not bring, a few at a time as before it.
  const alone = async () => {
    for (let symbol; (symbol = waiting.keys().next().value) !== undefined;) {
      const { resolve, reject, signal } = take(symbol)!;
      await single(symbol, interval, signal).then(resolve, reject);
    }
  };
  async function run(onAnswer: () => void) {
    const response = await eagleFetch('/api/chart-history?' + new URLSearchParams({ heads: symbols.join(','), interval }), { signal: cancel.signal });
    onAnswer();
    if (!response.ok && response.status !== 400 && response.status !== 404) {
      // The service or the session is down: the same answer for each, without asking again series by series.
      const body = await response.text();
      for (const symbol of [...waiting.keys()]) take(symbol)!.resolve(new Response(body, { status: response.status }));
      return;
    }
    if (!response.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('application/x-ndjson')) {
      void response.body?.cancel().catch(() => {});
      unsupported = true;
      return;
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const receive = (line: string) => {
      const tab = line.indexOf('\t');
      if (tab < 0) return;
      const { symbol, status, headers } = JSON.parse(line.slice(0, tab)) as { symbol: string; status: number; headers: Record<string, string> };
      take(symbol)?.resolve(new Response(line.slice(tab + 1), { status, headers }));
    };
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n');
      rest = lines.pop()!;
      for (const line of lines) receive(line);
    }
  }
  // After every series of the batch is waiting.
  queueMicrotask(() => {
    let answered = false;
    void run(() => { answered = true; }).catch((error: unknown) => {
      // Nothing answered: each series fails like its own request would. A stream cut halfway is completed below.
      if (!answered) for (const symbol of [...waiting.keys()]) take(symbol)!.reject(error);
    }).then(() => { if (!cancel.signal.aborted) for (let i = 0; i < 4; i++) void alone(); });
  });
  return { get: (symbol, signal) => new Promise((resolve, reject) => {
    waiting.set(symbol, { resolve, reject, signal });
    signal.addEventListener('abort', () => {
      if (!take(symbol)) return;
      reject(signal.reason);
      if (!waiting.size) cancel.abort();
    }, { once: true });
  }) };
}

/** Forgets that a server refused the batch (tests). */
export const resetHeadBatches = () => { unsupported = false; };
