import { accountLocal, accountStorageKey, storageGeneration } from '../accountStorage.ts';
import { libraryKey, readLibrary } from '../builder/library/libraryStore.ts';
import { parseChartOptions, readPanelCharts } from '../builder/program/chartOptions.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { WATCH_FLAG_IDS } from '../dashboard/marketData.ts';
import { checkKey, validAlert, validFilter } from '../eagle/connection.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { allDashboards, initialWorkspace, parseWorkspace, workspaceView } from '../workspace.ts';
import { markBuilderCreation, newWorkspaceEpoch } from './continuity.ts';

export type BackupIdentity = { project: string; actorId: string };
export type BackupPlan = {
  createdAt: string; workspace: boolean; scripts: number; library: boolean;
  preferences: number; recovery: number; entries: number; conflicts: number; canRestore: boolean;
};

// Preserve stored JSON verbatim. Readers can upgrade older formats in memory,
// but an export must never migrate, publish or rewrite a user's data.
type Entry = { key: string; value: string };
const format = 'eagle.local-backup';
const version = 1;
export const maxBackupBytes = 24 * 1024 * 1024;
const workspaceKey = 'eagle.workspace.v1';
const defaultsKey = 'eagle.chart.defaults.v1';
const chartsPrefix = 'eagle.builder.charts.';
const linksPrefix = 'eagle.builder.links.v1.';
const recoveryPrefix = 'eagle.builder.failed-save.v1.';
const fixedKeys = [projectKey, libraryKey, defaultsKey, workspaceKey];
const prefixes = [chartsPrefix, linksPrefix, recoveryPrefix];

function withinLimit(json: string) {
  return json.length <= maxBackupBytes && new Blob([json]).size <= maxBackupBytes;
}

export function currentBackupIdentity(): BackupIdentity | undefined {
  try {
    const match = /^eagle\.account\.v1:([^:]+):([^:]+):$/.exec(accountStorageKey(''));
    if (match) return { project: decodeURIComponent(match[1]), actorId: decodeURIComponent(match[2]) };
  } catch { /* Signed out or paused. */ }
}

function requireOwner(identity: BackupIdentity) {
  const active = currentBackupIdentity();
  if (!active || active.project !== identity.project || active.actorId !== identity.actorId)
    throw Error('This backup requires the same active account and project.');
}

async function withWorkspaceLock<T>(identity: BackupIdentity, run: () => T): Promise<T> {
  requireOwner(identity);
  const generation = storageGeneration();
  if (!navigator.locks) throw Error('Local backups require Web Locks.');
  return navigator.locks.request(accountStorageKey(workspaceKey), () => {
    requireOwner(identity);
    if (generation !== storageGeneration()) throw Error('Your session changed. Try again.');
    return run();
  });
}

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid or unsupported Eagle backup.');
}

function record(value: unknown, fields?: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
  if (fields) check(Object.keys(value).every(key => fields.includes(key)));
}

// Keep in sync with dashboard/panelConnections. Unlike the UI, reject a
// partially unreadable record instead of quietly dropping preferences.
function validateLinks(value: unknown) {
  record(value, ['groups', 'panels']);
  record(value.groups);
  record(value.panels);
  for (const [color, group] of Object.entries(value.groups)) {
    check(WATCH_FLAG_IDS.some(id => id === color));
    record(group, ['period', 'filters', 'alerts']);
    const { period, filters, alerts } = group;
    record(filters);
    check(typeof period === 'string' && Object.keys(filters).length <= 32 &&
      Object.keys(filters).every(checkKey) && Object.values(filters).every(validFilter));
    check(Array.isArray(alerts) && alerts.length <= 50 && alerts.every(rule =>
      typeof rule?.symbol === 'string' && validAlert(rule, [{ symbol: rule.symbol, period }])));
  }
  for (const panel of Object.values(value.panels)) {
    record(panel);
    check(Object.keys(panel).length <= 64 && Object.keys(panel).every(checkKey) && JSON.stringify(panel).length <= 16_384);
  }
}

// Auth, per-tab state, remote sync queues and unknown stores are never read.
// Also reject credential fields inside extensible data such as panel settings.
// Free text and private script sources are user content. Keep this file private.
const credentialField = /(auth|authorization|password|credentials?|secret|secretkey|apikey|privatekey|token|servicerolekey|sessionid|cookie)$/;
function parseRecord(raw: string, workspace: boolean): unknown {
  return JSON.parse(raw, (key, value) => {
    check(!['__proto__', 'prototype', 'constructor'].includes(key));
    const name = key.toLowerCase().replace(/[.\s_-]/g, '');
    // Trading sessions and on-chain tickers also use these names.
    if (name === 'session') check(workspace && ['All', 'Each', 'Pre-market', 'Market', 'Post-market', 'Extended',
      'Pre', 'Regular', 'Post', 'Daily'].includes(value));
    else if (name === 'token') check(workspace && typeof value === 'string' && /^[A-Z0-9.-]{1,12}$/.test(value));
    else check(!credentialField.test(name));
    return value;
  });
}

function validateScriptFields(data: unknown) {
  record(data, ['id', 'type', 'name', 'source', 'section', 'baseline', 'pinned']);
  check((data.pinned === undefined || typeof data.pinned === 'boolean') &&
    (data.baseline === undefined || typeof data.baseline === 'string'));
}

function validateEntry({ key, value }: Entry, plan: BackupPlan) {
  const data = parseRecord(value, key === workspaceKey);
  if (key === workspaceKey) {
    record(data, ['version', 'folders', 'looseDashboards', 'chartLibrary', 'catalogApps', 'catalogPreferences',
      'dashboardDefaults', 'favoriteFlags', 'activeFolderId', 'activeDashboardId', 'settingsSection', 'toolbarWidgets',
      'appearance', 'profile', 'supportHistory', 'aiTerminal', 'openPositions', 'journalSetup', 'journalDateRange',
      'journalTrades', 'journalNotebook', 'journalTheses', 'strategies', 'strategyFolders', 'journalModelBooks',
      'assetAlerts', 'assetAlertTriggers', 'brandDivider', 'brandDividerShape', 'topbarDividers', 'view']);
    check((data.version === 1 || !Object.hasOwn(data, 'view')) && parseWorkspace(value));
    plan.workspace = true;
  } else if (key === projectKey) {
    const files = readProjects(value);
    for (const file of files) validateScriptFields(file);
    plan.scripts = files.length;
  } else if (key === libraryKey) {
    record(data, ['schema', 'actor', 'publications', 'installations', 'favorites', 'following', 'comments']);
    readLibrary(value);
    plan.library = true;
  } else if (key === defaultsKey) {
    parseChartOptions(data);
    plan.preferences++;
  } else {
    const prefix = prefixes.find(start => key.startsWith(start));
    check(prefix && /^[\w:-]+(?:\.[\w:-]+)*$/.test(key.slice(prefix.length)));
    if (prefix === recoveryPrefix) {
      validateScriptFields(data);
      const [file] = readProjects('[' + value + ']');
      check(key === recoveryPrefix + file.id && 'baseline' in file);
      plan.recovery++;
    } else {
      if (prefix === chartsPrefix) {
        record(data);
        check(Object.keys(readPanelCharts(data)).length === Object.keys(data).length);
      } else validateLinks(data);
      plan.preferences++;
    }
  }
}

function validate(entries: unknown, createdAt: string): { entries: Entry[]; plan: BackupPlan } {
  check(Array.isArray(entries));
  const plan: BackupPlan = { createdAt, workspace: false, scripts: 0, library: false,
    preferences: 0, recovery: 0, entries: entries.length, conflicts: 0, canRestore: false };
  const seen = new Set<string>();
  for (const entry of entries) {
    record(entry, ['key', 'value']);
    const { key, value } = entry;
    check(typeof key === 'string' && typeof value === 'string' && !seen.has(key));
    seen.add(key);
    validateEntry({ key, value }, plan);
  }
  return { entries, plan };
}

export type BuilderCheckpoint = { workspace: string | null; projects: string | null; library: string | null };

export function captureCheckpoint(workspace: string | null): BuilderCheckpoint {
  return { workspace, projects: accountLocal.getItem(projectKey), library: accountLocal.getItem(libraryKey) };
}

// Check references before import, but keep raw exports available even for a
// damaged device. Legacy backups without linked Builder items remain valid.
function checkBuilderLinks(entries: Entry[]) {
  const values = new Map(entries.map(({ key, value }) => [key, value]));
  const raw = values.get(workspaceKey);
  if (!raw) return;
  const state = parseWorkspace(raw);
  check(state);
  const files = new Map([...readProjects(values.get(projectKey) ?? null),
    ...readLibrary(values.get(libraryKey) ?? null).installations].map(file => [file.id, file]));
  for (const app of state.catalogApps ?? []) {
    if (app.engine !== 'jsx') continue;
    const file = files.get(app.kind.slice(7));
    check(file?.type === 'Panel' && file.source === app.source && file.name === app.name);
  }
  for (const page of allDashboards(state)) {
    for (const data of [page.marketData, ...(page.panels ?? []).map(panel => panel.watchlist)]) {
      for (const [name, id] of Object.entries(data?.customWatchMetricOwners ?? {})) {
        const file = files.get(id);
        check(file?.type === 'Metric' && file.name.toUpperCase() === name &&
          file.source.trim() === data?.customWatchMetrics?.[name]);
      }
    }
    for (const panel of page.panels ?? []) {
      for (const study of panel.chartSettings?.indicators ?? []) {
        if (study.kind === 'builder') check(study.builder && files.get(study.builder.id)?.type === 'Indicator');
      }
    }
  }
}

export async function exportLocalBackup(identity: BackupIdentity, previousWorkspace?: string, builder?: BuilderCheckpoint): Promise<string> {
  const { project, actorId } = identity;
  return withWorkspaceLock({ project, actorId }, () => {
    const entries: Entry[] = [];
    const originals = builder ? new Map([[workspaceKey, builder.workspace], [projectKey, builder.projects], [libraryKey, builder.library]]) : undefined;
    for (const key of [...fixedKeys, ...prefixes.flatMap(prefix => accountLocal.keysStartingWith(prefix))]) {
      const value = originals?.has(key) ? originals.get(key)!
        : key === workspaceKey && previousWorkspace !== undefined ? previousWorkspace : accountLocal.getItem(key);
      if (value !== null) entries.push({ key, value });
    }
    const createdAt = new Date().toISOString();
    try {
      validate(entries, createdAt);
      if (previousWorkspace !== undefined || builder) checkBuilderLinks(entries);
    }
    catch { throw Error('Some local data is unreadable or unsafe to export. Nothing has been changed.'); }
    const json = JSON.stringify({ format, version, createdAt, project, actorId, entries });
    check(withinLimit(json));
    return json;
  });
}

// Opening Settings on a new browser persists navigation. Require an exact
// match against what Eagle writes for a fresh workspace with only that view.
// Comparing parsed states instead could discard unknown fields or migrations.
function pristineWorkspace(raw: string) {
  const state = parseWorkspace(raw);
  return !!state && raw === serializeWorkspace({ ...initialWorkspace(), ...workspaceView(state) });
}

function prepare(identity: BackupIdentity, json: string) {
  requireOwner(identity);
  check(typeof json === 'string' && withinLimit(json));
  let result: ReturnType<typeof validate>;
  try {
    const data: unknown = JSON.parse(json);
    record(data, ['format', 'version', 'createdAt', 'project', 'actorId', 'entries']);
    check(data.format === format && data.version === version &&
      data.actorId === identity.actorId && data.project === identity.project &&
      typeof data.createdAt === 'string' && new Date(data.createdAt).toISOString() === data.createdAt);
    result = validate(data.entries, data.createdAt);
    checkBuilderLinks(result.entries);
  } catch { throw Error('Invalid or incompatible backup for this account and project.'); }
  const { entries, plan } = result;
  let previousWorkspace: string | null = null;
  for (const { key } of entries) {
    const current = accountLocal.getItem(key);
    if (current === null) continue;
    if (key === workspaceKey && pristineWorkspace(current)) previousWorkspace = current;
    else plan.conflicts++;
  }
  plan.canRestore = !!navigator.locks && entries.length > 0 && plan.conflicts === 0;
  return { entries, plan, previousWorkspace };
}

export function inspectLocalBackup(identity: BackupIdentity, json: string): BackupPlan {
  return prepare(identity, json).plan;
}

export async function restoreLocalBackup(identity: BackupIdentity, json: string): Promise<BackupPlan> {
  const owner = { project: identity.project, actorId: identity.actorId };
  return withWorkspaceLock(owner, () => {
    // Revalidate after waiting, even if a preview already passed. Write the
    // workspace last, after its dependencies. Never replace a live record.
    const { entries, plan, previousWorkspace } = prepare(owner, json);
    if (plan.conflicts) throw Error('Local data already exists. Nothing was restored.');
    if (!plan.canRestore) throw Error('This backup has no data to restore.');
    const written: Entry[] = [];
    try {
      if (plan.workspace) newWorkspaceEpoch();
      for (const { key } of entries) {
        if (key === projectKey || key === libraryKey) markBuilderCreation(key);
      }
      entries.sort((a, b) => Number(a.key === workspaceKey) - Number(b.key === workspaceKey));
      for (const entry of entries) {
        check(accountLocal.getItem(entry.key) === (entry.key === workspaceKey ? previousWorkspace : null));
        accountLocal.setItem(entry.key, entry.value);
        written.push(entry);
      }
      for (const { key, value } of written) check(accountLocal.getItem(key) === value);
    } catch {
      // Preference writers do not all take the workspace lock. Never remove
      // data that changed in a different tab during this attempt.
      let incomplete = false;
      for (const { key, value } of written.reverse()) {
        try {
          if (accountLocal.getItem(key) !== value) continue;
          if (key === workspaceKey && previousWorkspace !== null) accountLocal.setItem(key, previousWorkspace);
          else accountLocal.removeItem(key);
        } catch { incomplete = true; }
      }
      if (incomplete) throw Error('Restore failed and could not be fully rolled back. Check local data before retrying.');
      throw Error('Restore failed. The attempted writes were rolled back.');
    }
    return plan;
  });
}
