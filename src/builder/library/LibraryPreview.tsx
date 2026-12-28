import { useEffect, useState } from 'react';
import { sectionLabel } from '../../dashboard/catalog.ts';
import { Icon } from '../BuilderToolbar.tsx';
import { Preview } from '../Preview.tsx';
import { CategoryField, ProjectHeader, ScriptModal } from '../ScriptDialog.tsx';
import type { Project } from '../scripts.ts';
import { LibraryIcon } from './LibraryIcon.tsx';
import { Overview, PublicationByline, PublicationSource, PublicationTabs, Updates, type PublicationView } from './PublicationDetails.tsx';
import { usePublicationComments } from './PublicationComments.tsx';
import { useCover } from './PublicationThumbnail.tsx';
import { PublicationAnalysis } from './PublicationGuide.tsx';
import type { Publication } from './publications.ts';
import type { LibraryActions, LibraryView } from './libraryStore.ts';

type Props = {
  item: Publication;
  projects: Project[];
  library: LibraryView;
  actions: LibraryActions;
  expanded: boolean;
  expand: () => void;
  back: () => void;
  openCopy: (item: Publication) => void;
  editOriginal?: (item: Publication) => void;
};

const destinations = { Panel: 'Add to Apps', Indicator: 'Add indicator', Metric: 'Add to Screener' };
const locations = { Panel: 'Add Apps', Indicator: 'Chart → Indicators → Saved indicators', Metric: 'Screener → Saved metrics' };
const removal = {
  Panel: 'Removing this panel also removes its instances from your dashboards.',
  Indicator: 'Removing this indicator clears it from charts, favorites and templates.',
  Metric: 'Remove references in formulas, columns and filters before removing the metric.',
};

type Installation = LibraryView['installed'][string];
export function InstallDialog({ item, installed, install, close }: {
  item: Pick<Publication, 'name' | 'section' | 'type' | 'version'>;
  installed?: Installation; install: (section?: Project['section']) => Promise<void>; close: () => void;
}) {
  const [section, setSection] = useState(installed?.section ?? item.section);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [opened] = useState(() => ({ version: item.version, installed: installed?.version }));
  const stale = opened.version !== item.version || opened.installed !== installed?.version;
  const update = installed && installed.version !== item.version;
  const extend = installed?.onDashboard === false && item.type === 'Metric';
  const title = update ? 'Update installation' : installed && !extend ? 'Remove from Installed' : destinations[item.type];

  async function submit(destination?: Project['section']) {
    if (busy || stale) return;
    setError('');
    setBusy(true);
    try { await install(destination); close(); }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not change the installation. Try again.');
      setBusy(false);
    }
  }
  return <ScriptModal native label={title} onCancel={close} busy={busy}>
    <form className="el-install" onSubmit={event => {
      event.preventDefault();
      void submit(installed && !update && !extend ? undefined : section);
    }}>
      <ProjectHeader title={title} onCancel={close} busy={busy}/>
      <div className="el-install-name"><Icon name={item.type}/>{item.name}</div>
      {!installed && item.type === 'Panel' && <CategoryField value={section} change={setSection}/>}
      {installed && item.type === 'Panel' && <p>Category · {sectionLabel(installed.section)}</p>}
      <p>{locations[item.type]}{installed?.name && ' · ' + installed.name}</p>
      {update && <p>Installed v{installed.version} → v{item.version}</p>}
      {extend && <p>Add this metric to the current dashboard. Remove applies to all linked dashboards.</p>}
      {installed && <p>{removal[item.type]}</p>}
      {stale ? <p role="alert">This publication changed. Close the dialog and check the new version.</p>
        : error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={close} disabled={busy}>Cancel</button>
        {(update || extend) && <button type="button" onClick={() => void submit()} disabled={busy || stale}>Remove</button>}
        <button className="eb-primary" type="submit" disabled={busy || stale}>
          <Icon name={update ? 'check' : installed && !extend ? 'close' : 'new'} size={13}/>
          {update ? 'Update' : installed && !extend ? 'Remove' : 'Add'}
        </button>
      </footer>
    </form>
  </ScriptModal>;
}

export function InteractivePreview({ item, projects }: { item: Project; projects: Project[] }) {
  const [size, setSize] = useState('Fit');
  const [revision, reset] = useState(0);
  return <div className="eb-pane eb-right">
    <div className="grid-panel-header eb-head">
      <div className="eb-spacer"/>
      <button type="button" title="Reset preview" aria-label="Reset preview"
        onClick={() => { reset(n => n + 1); setSize('Fit'); }}>
        <Icon name="reset" size={13}/>
      </button>
    </div>
    <div className="eb-output">
      <div className="eb-preview-host">
        <Preview key={revision} file={item} projects={projects} code={item.source} revision={revision} size={size} setSize={setSize}/>
      </div>
    </div>
  </div>;
}

export function LibraryPreview({ item: selected, projects, library, actions, expanded, expand, back, openCopy, editOriginal }: Props) {
  const blocked = selected.protected && !selected.owned;
  const thumbnail = useCover({ item: selected, loadCover: library.loadCover });
  const loadDetails = library.loadDetails;
  type Details = Awaited<ReturnType<NonNullable<typeof loadDetails>>>;
  const [details, setDetails] = useState<{ item: Publication; data?: Details }>();
  useEffect(() => {
    if (!loadDetails || selected.localOnly) return;
    const controller = new AbortController();
    loadDetails(selected, controller.signal).then(data => {
      if (!controller.signal.aborted) setDetails({ item: selected, data });
    }, () => {
      if (!controller.signal.aborted) setDetails({ item: selected });
    });
    return () => controller.abort();
  }, [selected, loadDetails]);
  const selectedDetails = details?.item === selected ? details.data : undefined;
  const detailsNotice = loadDetails && !selected.localOnly && !selectedDetails
    ? details?.item === selected ? 'Unable to load comments and updates. Reopen this publication.' : 'Loading…' : '';
  const [loaded, setLoaded] = useState<{ item: Publication; source?: string; error?: string }>();
  const loadSource = actions.loadSource;
  useEffect(() => {
    if (!loadSource || selected.source || blocked) return;
    const controller = new AbortController();
    loadSource(selected, controller.signal).then(source => {
      if (!controller.signal.aborted) setLoaded({ item: selected, source });
    }, () => {
      if (!controller.signal.aborted) setLoaded({ item: selected, error: 'Source unavailable. Reopen this release.' });
    });
    return () => controller.abort();
  }, [selected, loadSource, blocked]);
  const current = loaded?.item === selected ? loaded : undefined;
  const item = current?.source ? { ...selected, source: current.source } : selected;
  const unavailable = blocked ? 'Only the author can run this protected release.'
    : item.source ? '' : current?.error ?? 'Loading source…';
  const [tab, setView] = useState<PublicationView>('Overview');
  const view = tab === 'Code' && item.protected ? 'Overview' : tab;
  const [showInstall, setShowInstall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const favorite = library.favorites.includes(item.id);
  const author = item.authorId ?? item.author;
  const following = library.following.includes(author);
  const installed = library.installed[item.id];
  const comments = usePublicationComments(item, selectedDetails?.comments ?? library.comments[item.id] ?? [], actions);
  const addLabel = installed && installed.version !== item.version ? 'Update'
    : installed && installed.onDashboard !== false ? 'Installed' : destinations[item.type];
  const expandLabel = expanded ? 'Restore split view' : 'Maximize preview';
  async function run(action: () => void | Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not complete the action. Try again.'); }
    finally { setBusy(false); }
  }
  return <div className="el-preview-stack">
    <section className="grid-panel eb-pane el-publication" aria-label="Preview" data-view={view}>
      <header className="grid-panel-header eb-head">
        <button className="el-back" type="button" aria-label="Back to publications" onClick={back}><Icon name="back"/></button>
        <h2><span>Publication</span></h2>
        <div className="eb-spacer"/>
        <span className="el-access">
          {item.protected ? <LibraryIcon name="lock" size={13}/> : <Icon name="code" size={14}/>}
          {item.localOnly && 'Local only · '}{item.protected ? 'Protected source' : 'Open source'}
        </span>
        <button type="button" title={expandLabel} aria-label={expandLabel} onClick={expand}>
          <Icon name={expanded ? 'restore' : 'expand'} size={13}/>
        </button>
      </header>
      <div className="eb-toolbar el-actions">
        <h2>{item.name}</h2>
        <button type="button" className="eb-save" disabled={busy}
          onClick={() => void run(() => actions.favorite(item.id, !favorite))} aria-label="Favorite"
          title={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorite}>
          <LibraryIcon name="star" filled={favorite} size={13}/><span>Favorite</span>
        </button>
        {item.owned && editOriginal && <button type="button" className="eb-save" aria-label="Edit original"
          title="Resume the linked script in Builder" disabled={busy || !!unavailable} onClick={() => void run(() => editOriginal(item))}>
          <Icon name="code" size={13}/><span>Edit original</span>
        </button>}
        {!item.protected && <button type="button" className="eb-save" aria-label="Open in Builder"
          title="Open an editable copy in Builder" disabled={busy || !!unavailable} onClick={() => void run(() => openCopy(item))}>
          <Icon name={item.owned ? 'copy' : 'code'} size={13}/><span>Open in Builder</span>
        </button>}
        <button type="button" className="eb-save" disabled={!!unavailable} title={unavailable || (installed ? 'Manage installation' : addLabel)}
          aria-label={addLabel} onClick={() => setShowInstall(true)} aria-pressed={!!installed}>
          <Icon name={installed ? 'check' : 'new'} size={13}/><span>{addLabel}</span>
        </button>
      </div>
      <PublicationByline item={item} following={following} busy={busy}
        toggleFollow={() => void run(() => actions.follow(author, !following))}
        comments={comments.count} openComments={() => setView('Comments')}/>
      <PublicationTabs item={item} view={view} change={setView} comments={comments.count}/>
      <div className="eb-pane el-view" aria-label="Publication details">
        {view === 'Overview' && <Overview item={{ ...item, thumbnail }} open={() => setView('Preview')}/>}
        {(view === 'Code' || view === 'Preview') && unavailable && <p className="eb-library-note">{unavailable}</p>}
        {view === 'Preview' && !unavailable && <InteractivePreview item={item} projects={projects}/>}
        {view === 'Analysis' && <div className="el-article"><PublicationAnalysis item={item}/></div>}
        {view === 'Comments' && (detailsNotice || comments.content)}
        {view === 'Code' && !item.protected && !unavailable && <PublicationSource item={item}/>}
        {view === 'Updates' && (detailsNotice || <Updates item={{ ...item, updates: selectedDetails?.updates ?? item.updates }}/>)}
      </div>
    </section>
    {showInstall && <InstallDialog item={item} installed={installed} install={section => actions.install(item, section)}
      close={() => setShowInstall(false)}/>}
    {error && <div role="alert" className="storage-warning">{error}</div>}
  </div>;
}
