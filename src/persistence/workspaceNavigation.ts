type Document = Record<string, unknown>;
type Folder = { id: string; name: string; dashboards: string[] };
type Navigation = { version: 1; looseDashboards: string[]; folders: Folder[] };

function valid(doc: Document): doc is Navigation {
  if (doc?.version !== 1 || Object.keys(doc).length !== 3 || !Array.isArray(doc.folders)) return false;
  const ids = new Set<string>();
  const names = new Set<string>();
  function unique(id: unknown) {
    if (typeof id !== 'string' || !id || ids.has(id)) return false;
    ids.add(id);
    return true;
  }
  if (!Array.isArray(doc.looseDashboards) || !doc.looseDashboards.every(unique)) return false;
  for (const folder of doc.folders) {
    if (!folder || Object.keys(folder).length !== 3 || !unique(folder.id) ||
        typeof folder.name !== 'string' || !folder.name.trim() ||
        !Array.isArray(folder.dashboards) || !folder.dashboards.every(unique)) return false;
    const name = folder.name.trim().toLowerCase();
    if (names.has(name)) return false;
    names.add(name);
  }
  return true;
}

// Every common ID is an anchor. Between anchors, take the smaller available
// ID first so either browser gets the same order without sorting either list.
export function mergeAdditions(base: string[], left: string[], right: string[]): string[] | undefined {
  const l = new Set(left);
  const r = new Set(right);
  if (base.some(id => !l.has(id) || !r.has(id))) return;
  const result: string[] = [];
  let i = 0, j = 0, matched = 0;
  while (i < left.length || j < right.length) {
    const a = left[i], b = right[j];
    if (a === b) {
      if (a === base[matched]) matched++;
      result.push(a);
      i++;
      j++;
    } else if (a !== undefined && !r.has(a) && (b === undefined || l.has(b) || a < b)) {
      result.push(a);
      i++;
    } else if (b !== undefined && !l.has(b)) {
      result.push(b);
      j++;
    } else return; // Two common IDs appear in opposite orders.
  }
  return matched === base.length ? result : undefined;
}

export function mergeNavigation(base: Document, local: Document, remote: Document): Navigation | undefined {
  if (!valid(base) || !valid(local) || !valid(remote)) return;
  const looseDashboards = mergeAdditions(base.looseDashboards, local.looseDashboards, remote.looseDashboards);
  const byId = (nav: Navigation) => new Map(nav.folders.map(folder => [folder.id, folder]));
  const before = byId(base), left = byId(local), right = byId(remote);
  const order = mergeAdditions([...before.keys()], [...left.keys()], [...right.keys()]);
  if (!looseDashboards || !order) return;

  const folders: Folder[] = [];
  for (const id of order) {
    const old = before.get(id), a = left.get(id), b = right.get(id);
    const name = a?.name ?? b!.name;
    if ((old && old.name !== name) || (b && b.name !== name)) return;
    const dashboards = mergeAdditions(old?.dashboards ?? [], a?.dashboards ?? [], b?.dashboards ?? []);
    if (!dashboards) return;
    folders.push({ id, name, dashboards });
  }
  // Individually valid branches can still place the same new ID in different
  // folders, reuse a dashboard ID for a folder, or add duplicate folder names.
  const result: Navigation = { version: 1, looseDashboards, folders };
  return valid(result) ? result : undefined;
}
