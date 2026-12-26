import { controlOpening, lazyOpening, openingMark } from './access/startup.ts';
// Only on the staging site, by explicit opt-in. The numbers stay in this document.
// "base" repeats the two old request schedules on the same deployment, account and layout.
const mode = import.meta.env?.EAGLE_ACCESS_ENV === 'staging' && typeof window !== 'undefined'
  ? new URLSearchParams(window.location.search).get('eaglePerf') : null;
export const baseline = mode === 'base';
export const meter = baseline || mode === 'on' || mode === 'origin' || mode === 'probe' ? createMeter() : undefined;
if (mode === 'probe') void import('./historyComparison.ts').then(module => module.installComparison());

function createMeter() {
  const box = document.createElement('output');
  box.setAttribute('aria-label', 'Eagle timings');
  box.style.cssText = 'position:fixed;bottom:2px;right:2px;z-index:2147483646;background:#071827;color:#a8e8ff;font:12px monospace;pointer-events:none;padding:4px 8px;white-space:pre';
  document.body.append(box);
  const recent: { label: string }[] = [];
  let long = 0, blocked = 0;
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver(entries => {
      for (const task of entries.getEntries()) { long++; blocked += task.duration; }
    }).observe({ type: 'longtask', buffered: true });
  }
  function display() { box.textContent = recent.map(row => row.label).join('\n'); }
  let action = 'open', target = '', start = 0, hidden = document.hidden, generation = 0;
  let pageDone = false, priceDone = false;
  document.addEventListener('visibilitychange', () => { if (document.hidden) hidden = true; });
  function begin(name: string, ticker = '') {
    generation++;
    action = name;
    target = ticker;
    start = performance.now();
    hidden = document.hidden;
    pageDone = !!ticker;
    priceDone = false;
  }
  function mark(kind: 'layout' | 'chart', ticker = '') {
    if ((kind === 'chart' ? priceDone : pageDone) || (target && ticker !== target)) return;
    const run = generation;
    // Record React's commit independently of frame scheduling in throttled windows.
    if (kind === 'chart') priceDone = true;
    else pageDone = true;
    const origin = start;
    const ms = Math.round(performance.now() - origin);
    if (action === 'open') openingMark(kind);
    const network = performance.getEntriesByType('resource').filter(entry =>
      entry.startTime >= origin && entry.name.startsWith(location.origin + '/api/chart-history?'));
    const cost = network.length ? Math.round(Math.max(...network.map(e => e.duration))) + 'ms' : '-';
    const prices = network.filter(e => new URL(e.name).searchParams.get('symbol') === ticker &&
      !new URL(e.name).searchParams.has('before')) as PerformanceResourceTiming[];
    const via = prices.map(e => e.serverTiming?.some(t => t.name === 'relay') ? 'local' : 'remote').join(',');
    if (action === 'open' && kind === 'layout') {
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const access = resources.find(e => e.name === location.origin + '/api/access');
      const profile = resources.find(e => e.name.endsWith('/rest/v1/rpc/eagle_team_profile'));
      const stage = (name: string) => Math.round(access?.serverTiming?.find(t => t.name === name)?.duration ?? -1);
      const time = (r?: PerformanceResourceTiming) => r ? Math.round(r.startTime) + '+' + Math.round(r.duration) : '-';
      recent.push({ label: [controlOpening ? 'control' : lazyOpening ? 'lazy' : 'startup', 'access', time(access),
        'server', stage('access'), 'profile', stage('profile'), 'browser profile', time(profile)].join(' ') });
      if (access && mode === 'on' && new URLSearchParams(location.search).has('detail')) {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        const point = (name: string) => performance.getEntriesByName('eagle:' + name, 'mark')[0]?.startTime ?? -1;
        const marks = ['entry', 'accessCode', 'client', 'watch', 'session', 'appCode', 'verified'];
        const network = [access.requestStart - access.startTime, access.responseStart - access.requestStart,
          access.responseEnd - access.responseStart];
        recent.push({ label: [
          'html (first/end) ' + [nav?.responseStart ?? -1, nav?.responseEnd ?? -1].map(Math.round).join('/'),
          marks.join('/') + ' ' + marks.map(name => Math.round(point(name))).join('/'),
          'access (pre/wait/body) ' + network.map(Math.round).join('/') + ' auth/account ' + stage('auth') + '/' + stage('account'),
        ].join('\n') });
      }
    }
    if (action === 'open' && kind === 'chart') {
      const first = prices[0];
      const code = performance.getEntriesByType('resource').find(e => e.name.includes('/ChartPanel-') && e.name.endsWith('.js'));
      const time = (r?: PerformanceEntry) => r ? Math.round(r.startTime) + '+' + Math.round(r.duration) : '-';
      recent.push({ label: ['module', time(code), 'first series', time(first)].join(' ') });
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const js = entries.filter(r => r.name.endsWith('.js'));
      const bytes = (list: PerformanceResourceTiming[]) => Math.round(list.reduce((sum, r) => sum + r.transferSize, 0) / 1024);
      const stage = (key: string) => Math.round(first?.serverTiming.find(t => t.name === key)?.duration ?? -1);
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      recent.push({ label: ['fcp', Math.round(fcp?.startTime ?? -1), 'resources', entries.length,
        'KiB', bytes(entries), 'jsKiB', bytes(js), 'long', long, Math.round(blocked),
        'claims/iam/remote/read', ...['claims','iam','remote','read'].map(stage)].join(' ') });
    }
    const row = { label: [mode, action, kind, ticker, hidden ? 'hidden' : ms + 'ms', 'hist', cost, via].filter(Boolean).join(' ') };
    recent.push(row);
    while (recent.length > 6) recent.shift();
    display();
    if (action === 'open' && kind === 'chart' && new URLSearchParams(location.search).has('detail')) {
      // A bounded observation window, not a declaration that all feeds settled.
      window.setTimeout(() => {
        if (generation !== run || hidden) return;
        const api = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
          .filter(r => r.name.startsWith(location.origin + '/api/'));
        const last = Math.round(Math.max(0, ...api.map(r => r.responseEnd)));
        const kb = Math.round(api.reduce((sum, r) => sum + r.transferSize, 0) / 1024);
        recent.push({ label: ['sample', Math.round(performance.now()), 'api', api.length, 'last', last, 'KiB', kb].join(' ') });
        display();
      }, 3000);
    }
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (generation !== run || hidden) return;
        row.label += ' 2raf ' + Math.round(performance.now() - origin) + 'ms';
        display();
      });
    });
    let second = 0;
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }
  return { begin, mark };
}
