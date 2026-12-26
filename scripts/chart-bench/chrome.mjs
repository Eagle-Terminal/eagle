// The installed Chrome with a fresh profile, driven over the DevTools protocol: its own window, closed at the end.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chromePath = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chromePath) throw new Error('Chrome not found: set CHROME_PATH');

export async function openChrome({ headless = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'eagle-bench-'));
  const child = spawn(chromePath, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion', '--window-size=1940,1180', ...(headless ? ['--headless=new'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start')), 20_000);
    child.stderr.on('data', data => { text += data; const found = /ws:\/\/\S+/.exec(text); if (found) { clearTimeout(timer); resolve(found[0]); } });
  });
  const socket = new WebSocket(endpoint);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let next = 0;
  const waiting = new Map(), errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { const { resolve, reject } = waiting.get(message.id) ?? {}; waiting.delete(message.id);
      if (!resolve) return; // Answered after its limit.
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result); }
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
  });
  // A step without an answer fails by name, and so does whatever still waits when the browser goes away: neither holds the run.
  let gone = false;
  socket.addEventListener('close', () => { gone = true; for (const { reject } of waiting.values()) reject(new Error('Chrome closed the connection')); waiting.clear(); });
  const listeners = new Set();
  socket.addEventListener('message', ({ data }) => { if (!listeners.size) return; const message = JSON.parse(data); if (message.method) for (const listen of listeners) listen(message); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (gone) { reject(new Error('Chrome closed the connection')); return; }
    const id = ++next, late = setTimeout(() => { waiting.delete(id); reject(new Error(`No answer in 180 s: ${method} ${String(params.expression ?? '').slice(0, 160)}`)); }, 180_000);
    const ended = done => value => { clearTimeout(late); done(value); };
    waiting.set(id, { resolve: ended(resolve), reject: ended(reject) });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const { targetInfos } = await send('Target.getTargets');
  const { sessionId } = await send('Target.attachToTarget', { targetId: targetInfos.find(item => item.type === 'page').targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await Promise.all(['Page', 'Runtime', 'Performance', 'HeapProfiler', 'Profiler'].map(domain => page(domain + '.enable')));
  await page('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await page('Page.bringToFront');
  return { page, errors, send, listeners, version: (await send('Browser.getVersion')).product,
    async close() {
      const exited = new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve));
      send('Browser.close').catch(() => {});
      const late = setTimeout(() => child.kill(), 10_000);
      await exited;
      clearTimeout(late);
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary profile */ }
    } };
}
