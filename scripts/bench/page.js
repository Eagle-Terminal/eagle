// Runs inside the measured page, before any of its scripts.
(() => {
  const bench = window.__bench = { long: [], writes: [], commits: 0, renders: 0, count: false };
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) bench.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    const start = performance.now();
    set.call(this, key, value);
    bench.writes.push({ key: String(key), size: String(value).length, ms: performance.now() - start });
  };
  const stringify = JSON.stringify;
  bench.serialize = [];
  JSON.stringify = function (...args) {
    const start = performance.now(), text = stringify.apply(this, args);
    if (text?.length > 20_000) bench.serialize.push({ size: text.length, ms: performance.now() - start });
    return text;
  };
  // Counts the components React actually rendered, the way React DevTools does. Only on for the counting runs.
  const visit = fiber => {
    const before = fiber.alternate;
    if ([0, 1, 11, 14, 15].includes(fiber.tag) && fiber.flags & 1) bench.renders++;
    if (before && fiber.child === before.child) return;
    for (let child = fiber.child; child; child = child.sibling) visit(child);
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { renderers: new Map(), supportsFiber: true, inject: () => 1, checkDCE() {}, onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {}, onCommitFiberRoot(_, root) { if (bench.count) { bench.commits++; visit(root.current); } } };
  const painted = () => new Promise(done => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => done(performance.now()); c.port2.postMessage(0); }));
  // The limit is a timer, not a check on each frame: Chrome draws no frames for a hidden window, so that check would never run.
  bench.until = (test, timeout = 15_000) => new Promise((resolve, reject) => {
    let over = false;
    const late = setTimeout(() => { over = true; reject(new Error((document.hidden ? 'Timed out in a hidden window, which gets no frames: ' : 'Timed out: ') + test)); }, timeout);
    const look = () => { try { if (over) return; if (test()) painted().then(at => { clearTimeout(late); resolve(at); }); else requestAnimationFrame(look); } catch (error) { clearTimeout(late); reject(error); } };
    look();
  });
  /** Milliseconds from an action to the paint that shows its result. */
  bench.timed = async (action, test) => { const start = performance.now(); action(); return await bench.until(test) - start; };
  bench.button = (label, scope = document) => { const found = [...scope.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent.trim() === label);
    if (!found) throw new Error('No button ' + label); return found; };
  bench.frames = () => { const times = []; let on = true; const step = t => { times.push(t); if (on) requestAnimationFrame(step); }; requestAnimationFrame(step);
    return () => { on = false; return times.slice(1).map((t, i) => t - times[i]); }; };
  bench.panels = () => document.querySelectorAll('.grid-panel').length;
  /** Charts whose legend shows a close, all of them of `symbol` when given. The legend and the candles are drawn together. */
  bench.candles = symbol => [...document.querySelectorAll('.chart-data-line')].filter(line => { const text = [...line.querySelectorAll('span')].map(span => span.textContent ?? '');
    return (!symbol || text[0] === symbol) && text.some(item => /^C [\d.]/.test(item)); }).length;
  bench.quoted = () => document.querySelector('.market-stock-row td[data-tone]') !== null;
  performance.setResourceTimingBufferSize(4000);
  bench.marks = {};
  /** Notes the first frame in which each condition holds, from the navigation. */
  bench.watch = (tests, timeout = 20_000) => { const waiting = new Map(Object.entries(tests));
    const step = () => { for (const [name, test] of waiting) if (test()) { waiting.delete(name); painted().then(at => { bench.marks[name] = at; }); }
      if (waiting.size && performance.now() < timeout) requestAnimationFrame(step); }; requestAnimationFrame(step); };
})();
