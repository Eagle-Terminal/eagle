import { useEffect, useState } from 'react';
import { accountSession, matchesStorageChange } from '../accountStorage.ts';
import { Builder } from '../builder/Builder.tsx';
import { initialSession, originalSession, projectKey, readProjects, sessionKey } from '../builder/scripts.ts';
import { copyScript } from '../builder/scriptTabs.ts';
import { notifyBuilderProjects } from '../builder/savedIndicators.ts';
import { validateSave } from '../builder/validateSave.ts';
import { PublicLibrary } from '../builder/library/PublicLibrary.tsx';
import { useLibrary } from '../builder/library/useLibrary.ts';
import type { Project } from '../builder/scripts.ts';
import { allDashboards, type Workspace } from '../workspace.ts';
import { PreviewMarket } from '../builder/previewMarket.ts';
import type { CommitBuilderProject } from '../useWorkspace.ts';
import { prepareProjectChange, projectUsage } from './builderStorage.ts';
import type { AppPage } from '../settingsNavigation.ts';

type StudioProps = { page: AppPage; state: Workspace; commit: CommitBuilderProject; openBuilder: () => void };

function builderProject(item: Project): Project {
  if (item.type !== 'Metric') return item;
  const name = item.name.normalize('NFD').replace(/\p{M}/gu, '')
    .toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^(?=\d)/, '_').slice(0, 32);
  return { ...item, name };
}

export function AppStudio(props: StudioProps) {
  const dashboard = allDashboards(props.state).find(item => item.id === props.state.activeDashboardId);
  return <PreviewMarket.Provider value={dashboard?.marketData}><Studio {...props}/></PreviewMarket.Provider>;
}

function Studio({ page, state, commit, openBuilder }: StudioProps) {
  function loadSaved() {
    try { return readProjects(); } catch { return null; }
  }
  const [projects, setProjects] = useState(loadSaved);
  useEffect(() => {
    const refresh = () => setProjects(loadSaved());
    const storage = (event: StorageEvent) => { if (matchesStorageChange(event, projectKey)) refresh(); };
    window.addEventListener('eagle:builder-received', refresh);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('eagle:builder-received', refresh);
      window.removeEventListener('storage', storage);
    };
  }, []);

  const library = useLibrary(state, commit, page === 'public-library');
  if (page === 'public-library') return <>
    {library.error && <div role="alert" className="storage-warning">{library.error}</div>}
    <PublicLibrary projects={projects ?? []} view={library.view} actions={library.actions} openBuilder={openBuilder}
      openSaved={item => {
        accountSession.setItem(sessionKey, JSON.stringify(originalSession(item, item)));
        openBuilder();
      }}
      editOriginal={publication => {
        const item = builderProject(library.originalSource(publication));
        const saved = readProjects().find(p => p.id === item.id);
        accountSession.setItem(sessionKey, JSON.stringify(originalSession(item, saved)));
        openBuilder();
      }}
      openCopy={publication => {
        const item = builderProject(library.copySource(publication));
        const fallback = { ...item, baseline: '' };
        const files = initialSession(fallback).files.filter(f => f !== fallback);
        const draft = copyScript(item, [...files, ...(projects ?? [])]);
        accountSession.setItem(sessionKey, JSON.stringify({ files: [...files, draft], active: draft.id }));
        openBuilder();
      }}/>
  </>;

  async function save({ id, type, name, section, source }: Project, metadata = false) {
    const item = { id, type, name, section, source };
    const previous = projects?.find(project => project.id === id);
    const checked = metadata ? undefined : await validateSave(item);
    let updated = new Map<string, Project>();
    await commit(projectKey, current => {
      const change = prepareProjectChange(current, previous, item, undefined, checked);
      if ('rewritten' in change) {
        const before = change.rewritten;
        const after = readProjects(change.value);
        for (const [otherId, original] of before) {
          if (JSON.stringify(projects?.find(p => p.id === otherId)) !== JSON.stringify(original))
            throw Error('A dependent formula changed in another tab. Reopen the Builder before renaming this field.');
        }
        updated = new Map(after.filter(p => before.has(p.id)).map(p => [p.id, p]));
      }
      return change;
    });
    // Keep the original versions of unrelated scripts for stale-write detection.
    setProjects(list => [...(list ?? []).filter(project => project.id !== id)
      .map(project => updated.get(project.id) ?? project), item]);
    if (type === 'Indicator') notifyBuilderProjects();
    return updated;
  }

  async function remove({ id }: Project) {
    const previous = projects?.find(project => project.id === id);
    if (!previous) throw new Error('This script is no longer saved.');
    const usage = projectUsage(state, previous);
    await commit(projectKey, current => prepareProjectChange(current, previous, previous, usage));
    setProjects(list => list?.filter(project => project.id !== id) ?? null);
    if (previous.type === 'Indicator') notifyBuilderProjects();
  }

  const scripts = (projects ?? []).map(item => {
    const section = item.type === 'Panel' && state.catalogPreferences?.sections?.['custom:' + item.id];
    return section ? { ...item, section } : item;
  });
  return <Builder projects={scripts} storageError={!projects} onSave={save} onDelete={remove}
    published={library.published} onPublish={library.publish} publishBlocked={library.publishBlocked}
    usageCount={item => projectUsage(state, item).length} />;
}
