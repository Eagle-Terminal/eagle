// Share only public research requests. Each subscriber validates its own contract and controls its own lifetime.
export function createResearchCache(limit = 64, budget = 8_000_000, now = Date.now) {
  type Entry = { promise: Promise<unknown>; until: number; bytes: number; pending: boolean };
  const entries = new Map<string, Entry>();
  let retained = 0, hits = 0, loads = 0;
  function drop(key: string) {
    const item = entries.get(key);
    if (item) { retained -= item.bytes; entries.delete(key); }
  }
  function load(url: string, ttl: number, retry = false, fetcher: typeof fetch = fetch) {
    const saved = entries.get(url);
    if (saved && (saved.pending || (!retry && saved.until > now()))) {
      hits++; entries.delete(url); entries.set(url, saved); return saved.promise;
    }
    drop(url);
    while (entries.size >= limit) {
      const victim = [...entries].find(([, item]) => !item.pending);
      if (!victim) return Promise.reject(new Error('Research queue full'));
      drop(victim[0]);
    }
    loads++;
    const entry: Entry = { bytes: 0, until: 0, pending: true, promise: Promise.resolve() };
    entry.promise = Promise.resolve().then(async () => {
      const response = await fetcher(url, { signal: AbortSignal.timeout(25_000), referrerPolicy: 'same-origin' });
      if (!response.ok) throw new Error('Research unavailable');
      const body = await response.text();
      const value = JSON.parse(body);
      entry.pending = false;
      entry.until = now() + Math.min(ttl, value?.stale ? 10_000 : url.startsWith('/api/cot') ? 900_000 : 60_000);
      entry.bytes = body.length * 2;
      retained += entry.bytes;
      while (retained > budget) {
        const victim = [...entries].find(([, item]) => item.bytes > 0);
        if (!victim) break;
        drop(victim[0]);
      }
      return value;
    }).catch(error => { drop(url); throw error; });
    entries.set(url, entry);
    return entry.promise;
  }
  return { load, stats: () => ({ retained, entries: entries.size, hits, loads }) };
}
export const researchCache = createResearchCache();
