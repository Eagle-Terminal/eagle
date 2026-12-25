// Chrome DevTools Protocol over Node's own WebSocket: no browser automation dependency.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const candidates = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

export async function launch({ width = 1440, height = 900, stepMs = 60_000, visible = false } = {}) {
  const binary = candidates.find(path => path && existsSync(path));
  if (!binary) throw new Error('Set CHROME_PATH to a Chrome or Chromium binary');
  const profile = await mkdtemp(join(tmpdir(), 'eagle-bench-'));
  const child = spawn(binary, [...(visible ? ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion'] : ['--headless=new']), '--remote-debugging-port=0', '--user-data-dir=' + profile, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--mute-audio', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let text = '';
    child.stderr.on('data', chunk => { text += chunk; const found = /ws:\/\/\S+/.exec(text); if (found) resolve(found[0]); });
    child.once('exit', () => reject(new Error('Chrome exited: ' + text)));
  });
  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const waiting = new Map(), handlers = new Set(), pages = new Set();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) { for (const handler of handlers) handler(message); return; }
    const { resolve, reject } = waiting.get(message.id) ?? {};
    if (!resolve) return; // Answered after its limit.
    waiting.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  };
  // A browser that is gone answers nothing more: what is still waiting fails instead of holding the run forever.
  let gone = false;
  socket.onclose = () => { gone = true; for (const { reject } of waiting.values()) reject(new Error('Chrome closed the connection')); waiting.clear(); };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (gone) { reject(new Error('Chrome closed the connection')); return; }
    // No single step takes this long: past it, the step fails by name instead of holding the run until its own limit.
    const own = ++id, late = setTimeout(() => { waiting.delete(own); reject(new Error(`No answer in ${stepMs / 1000} s: ${method} ${String(params.expression ?? '').slice(0, 120)}`)); }, stepMs);
    const ended = done => value => { clearTimeout(late); done(value); };
    waiting.set(own, { resolve: ended(resolve), reject: ended(reject) });
    socket.send(JSON.stringify({ id: own, method, params, sessionId }));
  });
  return {
    kill: () => child.kill(),
    async page() {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      pages.add(targetId);
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const call = (method, params) => send(method, params, sessionId);
      const errors = [];
      let bytes = 0, requests = 0;
      handlers.add(({ method, params, sessionId: from }) => {
        if (from !== sessionId) return;
        if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map(arg => arg.value ?? arg.description).join(' '));
        if (method === 'Network.loadingFinished') { bytes += params.encodedDataLength; requests++; }
      });
      for (const domain of ['Page', 'Runtime', 'Network', 'Performance']) await call(domain + '.enable');
      return {
        call, errors,
        /** Runs `action` under a trace and returns the main-thread milliseconds spent in each task type, without its children. */
        async trace(action, raw = false) {
          const events = [];
          let finished;
          const done = new Promise(resolve => { finished = resolve; });
          const listen = ({ method, params, sessionId: from }) => {
            if (from !== sessionId) return;
            if (method === 'Tracing.dataCollected') events.push(...params.value);
            if (method === 'Tracing.tracingComplete') finished();
          };
          handlers.add(listen);
          await call('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', ...(raw === 'plain' ? [] : raw === 'selectors' ? ['disabled-by-default-blink.debug'] : raw ? ['disabled-by-default-devtools.timeline.stack', 'disabled-by-default-devtools.timeline.invalidationTracking'] : [])] } });
          await action();
          await call('Tracing.end');
          await done;
          handlers.delete(listen);
          if (raw) return events;
          const threads = new Map();
          for (const event of events) if (event.ph === 'X' && event.dur) {
            const key = event.pid + ':' + event.tid;
            threads.set(key, [...threads.get(key) ?? [], event]);
          }
          const main = [...threads.values()].find(list => list.some(event => event.name === 'FunctionCall' || event.name === 'EventDispatch')) ?? [];
          const self = {}, stack = [];
          for (const event of main.sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
            while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= event.ts) stack.pop();
            if (stack.length) self[stack.at(-1).name] -= event.dur;
            self[event.name] = (self[event.name] ?? 0) + event.dur;
            stack.push(event);
          }
          return Object.fromEntries(Object.entries(self).map(([name, us]) => [name, Math.round(us / 1000)]).filter(([, ms]) => ms > 4).sort((a, b) => b[1] - a[1]).slice(0, 14));
        },
        traffic: () => ({ bytes, requests }), resetTraffic: () => { bytes = requests = 0; },
        async eval(expression) {
          const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          return result.value;
        },
        async metrics() {
          const { metrics } = await call('Performance.getMetrics');
          return Object.fromEntries(metrics.map(item => [item.name, item.value]));
        },
        close: () => { pages.delete(targetId); return send('Target.closeTarget', { targetId }); },
      };
    },
    /** Closes what a scenario that failed left open, so the next one does not share the machine with it. */
    async closePages() { for (const targetId of pages) await send('Target.closeTarget', { targetId }); pages.clear(); },
    async close() {
      const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise(done => child.once('exit', done));
      send('Browser.close').catch(() => {});
      const late = setTimeout(() => child.kill(), 10_000);
      await exited;
      clearTimeout(late);
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
