import { useState } from 'react';
import { APP_SECTIONS } from './catalog.ts';
import type { AppSection, CatalogEntry } from './catalog.ts';
import type { LocatedDashboard } from '../workspace.ts';
import { validWatchMetricName } from './marketData.ts';
import { compileWatchFormula } from './watchFormula.ts';
import type { ApplyAction } from '../useWorkspace.ts';

import { appPages } from '../settingsNavigation.ts';
import type { AppPage } from '../settingsNavigation.ts';
const artifactTypes = ['Panel', 'Metric', 'Indicator'] as const;
type Project = { id: string; name: string; type: typeof artifactTypes[number]; source: string; section: AppSection };
const projectKey = 'eagle.builder.v1';
const newProject = (): Project => ({ id: '', name: '', type: 'Panel', source: '', section: 'RESEARCH' });

function readProjects(): Project[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(projectKey) ?? '[]');
    return Array.isArray(saved) ? saved.filter(project => project && typeof project.id === 'string' &&
      typeof project.name === 'string' && artifactTypes.includes(project.type) && typeof project.source === 'string' &&
      APP_SECTIONS.includes(project.section)) : [];
  } catch { return []; }
}

export function AppStudio({ page, apply, apps, dashboard }: { page: AppPage; apply: ApplyAction; apps: CatalogEntry[]; dashboard?: LocatedDashboard }) {
  const [projects, setProjects] = useState(readProjects);
  const [draft, setDraft] = useState<Project>(newProject);
  const [status, setStatus] = useState('');
  async function save() {
    const item = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() };
    if (!item.name) return;
    if (item.type === 'Metric') {
      const field = item.name.toUpperCase();
      const formula = item.source.trim();
      if (!dashboard || !validWatchMetricName(field) || !compileWatchFormula(formula)) {
        setStatus('Open Builder from a dashboard and use a valid metric name and formula, such as PRICE / MA200.');
        return;
      }
      const saved = await apply({ type: 'update-market-data', id: dashboard.id, folderId: dashboard.folderId, update: current => ({
        ...current, customWatchMetrics: { ...current.customWatchMetrics, [field]: formula },
      }) });
      if (!saved) { setStatus('The dashboard could not save this metric.'); return; }
    }
    if (item.type === 'Panel') {
      const kind = 'custom:' + item.id;
      const app = { kind, name: item.name, section: item.section, source: item.source };
      const saved = await apply({ type: apps.some(entry => entry.kind === kind) ? 'edit-catalog-app' : 'create-catalog-app', app });
      if (!saved) { setStatus('This panel could not be saved. Check its name.'); return; }
    }
    const next = [...projects.filter(project => project.id !== item.id), item];
    try {
      localStorage.setItem(projectKey, JSON.stringify(next));
      setProjects(next);
      setDraft(item);
      setStatus(item.type === 'Panel' ? 'Saved to Apps.' : item.type === 'Metric' ? 'Saved to the dashboard Screener.' : 'Draft saved in this browser.');
    } catch { setStatus('This browser could not save the draft.'); }
  }

  return <section className="settings-content" aria-label={appPages[page]}>
    <h1>{appPages[page]}</h1>
    {page === 'public-library' ? <fieldset className="settings-card">
      <legend>Panels, metrics and indicators</legend>
      <p>Shared publishing is awaiting setup.</p>
    </fieldset> : <form className="settings-card" aria-label="Create panel" onSubmit={event => {
      event.preventDefault();
      void save();
    }}>
      <label>Project<select value={draft.id} onChange={event => {
        setDraft(projects.find(project => project.id === event.target.value) ?? newProject());
        setStatus('');
      }}><option value="">New project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <label>Type<select value={draft.type} disabled={Boolean(draft.id)} onChange={event => setDraft({ ...draft, type: event.target.value as Project['type'] })}>
        {artifactTypes.map(type => <option key={type}>{type}</option>)}
      </select></label>
      <label>App name<input aria-label="App name" value={draft.name} maxLength={80}
        onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      {draft.type === 'Panel' && <label>App category<select aria-label="App category" value={draft.section} onChange={event => setDraft({ ...draft, section: event.target.value as AppSection })}>
        {APP_SECTIONS.map(section => <option key={section}>{section}</option>)}
      </select></label>}
      <label>Source code<textarea className="builder-source" spellCheck={false} rows={10} value={draft.source} maxLength={10000}
        onChange={event => setDraft({ ...draft, source: event.target.value })} /></label>
      <p>{draft.type === 'Metric' ? 'Use a formula over market fields, for example PRICE / MA200.' : 'Source is stored as text. Running custom code is awaiting setup.'}</p>
      <button type="submit" className="settings-button" disabled={!draft.name.trim()}>Save</button>
      {status && <p role="status">{status}</p>}
    </form>}
  </section>;
}
