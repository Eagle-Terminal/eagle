import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const validCut = value => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function researchBatch(params) {
  const members = params.get('symbols')?.split(',') ?? [];
  if (!members.length || members.length > 32 || !validCut(params.get('asOf')) ||
    members.some(s => !/^(?=.*[A-Z0-9])[A-Z0-9.-]{1,12}$/.test(s))) return undefined;
  return [...new Set(members)];
}
const fields = ['profile', 'quarter', 'annual', 'estimates', 'guidance', 'earnings', 'dividends', 'ownership',
  'shortInterest', 'supplied', 'benchmark', 'historyFromListing', 'optionMoves'];
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const revisionOf = data => hash([data.symbol, data.sources, fields.map(key => data[key])]);
const folder = (root, symbol) => join(root, 'versions', symbol);

// One immutable, full observation per change. The latest file remains compatible with existing importers.
export async function publishInputs(root, input, at = Date.now()) {
  const { symbol } = input;
  if (!/^[A-Z0-9.-]{1,12}$/.test(symbol) || !/[A-Z0-9]/.test(symbol)) throw new Error('Invalid symbol');
  const dir = folder(root, symbol);
  await mkdir(dir, { recursive: true });
  const version = revisionOf(input);
  const collected = input.version === version && Number.isSafeInteger(input.collected) ? input.collected : at;
  const body = JSON.stringify({ ...input, version, collected });
  if (Buffer.byteLength(body) > 2_000_000) throw new Error('Snapshot too large');
  const file = join(dir, collected + '-' + version + '.json');
  const target = join(root, symbol + '.json');
  const suffix = '.' + randomUUID() + '.tmp';
  if (input.version !== version) {
    await writeFile(file + suffix, body, { mode: 0o600 });
    await rename(file + suffix, file);
  }
  await writeFile(target + suffix, body, { mode: 0o600 });
  await rename(target + suffix, target);
}

export async function readInputs(root, symbol, cut) {
  let path = join(root, symbol + '.json');
  if (cut) {
    const dir = folder(root, symbol);
    const until = Date.parse(cut) + 86400000;
    const match = (await readdir(dir)).filter(name => /^\d{13}-[a-f0-9]{64}\.json$/.test(name) &&
      Number(name.slice(0, 13)) < until).sort().at(-1);
    if (!match) return {};
    path = join(dir, match);
  }
  const bytes = await readFile(path);
  if (bytes.length > 2_000_000) throw new Error('Snapshot too large');
  const data = JSON.parse(bytes);
  if (data.symbol !== symbol || (data.version && data.version !== revisionOf(data)))
    throw new Error('Invalid snapshot');
  const result = {};
  for (const key of fields) {
    const value = data[key];
    if (value === undefined) continue;
    result[key] = cut && Array.isArray(value) ? value.filter(row =>
      row?.published == null || (validCut(row.published) && row.published <= cut)) : value;
  }
  if (data.version) result.observation = { version: data.version, collected: data.collected, cut,
    sources: data.sources, basis: 'observed-by-end-of-UTC-day' };
  return result;
}
