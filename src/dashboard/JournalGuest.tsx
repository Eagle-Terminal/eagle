import { useEffect, useRef, useState } from 'react';
import { EagleLoading } from '../EagleLoading.tsx';
import type { AccessConfig } from '../access/configuration.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { MouseEvent } from 'react';
import { initialWorkspace, workspaceReducer, type Workspace } from '../workspace.ts';
import { DashboardGrid } from './DashboardGrid.tsx';
import { preloadParts } from '../lazyPart.tsx';
import { allJournalDates } from './journalView.ts';
import { isJournalShareApp, validJournalShare, validJournalSharePanel, validShareId } from './journalShare.ts';
import type { JournalShare } from './journalShare.ts';

export default function JournalGuest({ config, link }: { config: AccessConfig; link: string }) {
  const [snapshot, setSnapshot] = useState<JournalShare | null>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  // The Journal panels are a separate download: it starts while the shared copy is on its way.
  useEffect(preloadParts, []);
  useEffect(() => {
    if (!validShareId(link)) return;
    const request = new AbortController();
    void fetch(config.url + '/rest/v1/rpc/eagle_guest_journal', {
      method: 'POST', headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ link }), credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
    }).then(async response => {
      if (!response.ok) throw Error('Could not load share');
      const value = await response.json();
      if (!request.signal.aborted) setSnapshot(validJournalShare(value) ? value : null);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [config, link, revision]);

  if (snapshot) return <JournalGuestDashboard snapshot={snapshot} />;
  if (!failed && snapshot === undefined && validShareId(link)) return <EagleLoading />;
  return <main className="eagle-start">
    <div><img src="/assets/eagle.png" alt="" /><h1>Shared Journal</h1>
      {failed ? <><p role="alert">Could not load this dashboard.</p>
        <button type="button" className="settings-button" onClick={() => { setFailed(false); setRevision(value => value + 1); }}>Retry</button></> :
        <p role="alert">This dashboard link is unavailable.</p>}
    </div>
  </main>;
}

export function JournalGuestDashboard({ snapshot }: { snapshot: JournalShare }) {
  const id = 'shared-journal';
  const [workspace, setWorkspace] = useState<Workspace>(() => ({
    ...initialWorkspace(), folders: [], looseDashboards: [{ id, name: snapshot.name, bookmarked: false, panels: snapshot.panels }],
    activeFolderId: null, activeDashboardId: id,
  }));
  const currentWorkspace = useRef(workspace);
  const [catalog, setCatalog] = useState<HTMLElement | null>(null);
  const [range, setRange] = useState(allJournalDates);
  const dashboard = workspace.looseDashboards[0];
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    root.dataset.theme = snapshot.theme;
    document.title = snapshot.name + ' · Eagle';
    return () => {
      if (previous === undefined) delete root.dataset.theme;
      else root.dataset.theme = previous;
    };
  }, [snapshot]);

  const apply: ApplyAction = async action => {
    switch (action.type) {
      case 'add-dashboard-panel':
        if (!isJournalShareApp(action.panel.kind)) return false;
        break;
      case 'set-dashboard-panels':
        if (action.panels.length > 60 || !action.panels.every(validJournalSharePanel)) return false;
        break;
      case 'update-panel-options':
        break;
      default:
        return false;
    }
    if (action.id !== id || action.folderId !== null) return false;
    const before = currentWorkspace.current;
    const next = workspaceReducer(before, action);
    if (before === next) return false;
    currentWorkspace.current = next;
    setWorkspace(next);
    return true;
  };
  function toggleCatalog(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    setCatalog(current => current ? null : button);
  }
  return <>
    <header className="site-header">
      <div className="topbar">
        <div className="brand"><img className="brand-eagle" src="/assets/eagle.png" alt="" />
          {snapshot.theme === 'golden-hour' ? <span className="brand-wordmark brand-wordmark-sunset" role="img" aria-label="Eagle" /> :
            <img className="brand-wordmark" src="/assets/eagle-wordmark.svg" alt="Eagle" />}</div>
        <div className="topnav"><span className="topnav-item journal-guest-title" aria-current="page">{snapshot.name}</span></div>
        <button type="button" className="add-apps topbar-add-apps" aria-haspopup="dialog" aria-expanded={!!catalog}
          aria-controls={catalog ? 'apps-catalog' : undefined} onClick={toggleCatalog}>Apps</button>
      </div>
    </header>
    <main className="workspace" aria-label={snapshot.name}>
      <DashboardGrid dashboard={{ ...dashboard, folderId: null }} apply={apply}
        guestJournal={snapshot.data} journalTrades={snapshot.data.trades} openPositions={snapshot.data.positions}
        journalRange={range} onJournalRange={setRange} catalogAnchor={catalog} onCatalog={setCatalog}
        onToggleCatalog={toggleCatalog} onOpenAppPage={() => {}} themeSettings={null} appSounds={false} />
    </main>
  </>;
}
