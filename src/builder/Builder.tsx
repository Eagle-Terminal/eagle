import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BuilderStart, type ProjectAction } from './BuilderStart.tsx';
import type { RuntimeStatus } from './usePine.ts';
import { BuilderToolbar, Icon } from './BuilderToolbar.tsx';
import type { ViewSettings } from './BuilderToolbar.tsx';
import { BuilderTabs } from './BuilderTabs.tsx';
import { copyScript, insertTab, rememberClosed, togglePinned, type ClosedTab } from './scriptTabs.ts';
import { ConfirmScriptDialog, PublishDialog, ScriptDialog, type EditMode } from './ScriptDialog.tsx';
import { SourceEditor } from './SourceEditor.tsx';
import { Preview } from './Preview.tsx';
import { Splitter } from './Splitter.tsx';
import { previewThumbnail } from './previewThumbnail.ts';
import { validCover, type PublishedDraft, type PublishRequest } from './library/libraryStore.ts';
import { SdkReference } from './SdkReference.tsx';
import { checkSource, clearFailedSave, initialSession, keepFailedSave, newScript, sessionKey } from './scripts.ts';
import type { OpenScript, Problem, Project } from './scripts.ts';

import './builder.css';
import './builder-modes.css';

type Pane = 'editor' | 'preview';
type Props = {
  author?: string;
  projects: Project[]; storageError: boolean;
  onSave: (item: Project, metadata?: boolean) => Promise<void | ReadonlyMap<string, Project>>;
  published?: ReadonlyMap<string, PublishedDraft>;
  onPublish?: (request: PublishRequest) => Promise<string>;
  onDelete?: (item: Project) => Promise<void>; usageCount?: (item: Project) => number;
};
type Dialog =
  | { mode: EditMode; file: Project }
  | { mode: 'publish'; file: Project; thumbnail?: string; publication?: PublishedDraft }
  | { mode: 'discard'; files: OpenScript[]; dirty: OpenScript[] }
  | { mode: 'delete'; file: Project; saved: boolean; dirty: boolean; count: number };
const defaultView: ViewSettings = { fontSize: 13, wrap: true };
const defaultSplit = 47;

function refreshCleanTab(open: OpenScript, current?: Project): OpenScript {
  if (!current || open.type !== current.type || open.source !== open.baseline) return open;
  return { ...open, ...current, baseline: current.source };
}

export function Builder({ projects, author, storageError, onSave, onDelete, usageCount, published, onPublish }: Props) {
  const [session, setSession] = useState(() => {
    // The session belongs to this tab, but another one may have saved a newer revision.
    const restored = initialSession();
    const saved = new Map(projects.map(p => [p.id, p]));
    return { ...restored, files: restored.files.map(f => refreshCleanTab(f, saved.get(f.id))) };
  });
  const [dialog, setDialog] = useState<Dialog>();
  const { files, active } = session;
  const file = files.find(item => item.id === active)!;
  const [auto, setAuto] = useState(false);
  const [closed, setClosed] = useState<ClosedTab[]>([]);
  const [rendered, setRendered] = useState<OpenScript>();
  const [status, setStatus] = useState<RuntimeStatus>({pending: false});
  const [size, setSize] = useState('Fit');
  const [dimensions, setDimensions] = useState('');
  const previewHost = useRef<HTMLDivElement>(null);
  const [visualTab, setVisualTab] = useState<string>();
  const recent = useRef<string[]>([]);
  const [view, setView] = useState(defaultView);
  const [ratio, setRatio] = useState(defaultSplit);
  const [expanded, setExpanded] = useState<Pane>();
  const [sdk, setSdk] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [jump, setJump] = useState<{line: number; column: number; id: number}>();
  const [problem, setProblem] = useState<Problem>();
  const [message, setMessage] = useState('');
  const [sessionError, setSessionError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [revision, setRevision] = useState(0);
  const [reset, setReset] = useState(0);
  const snapshots = useRef(new Map<string, OpenScript>());
  const checkId = useRef(0);
  useEffect(() => {
    try { window.sessionStorage.setItem(sessionKey, JSON.stringify(session)); setSessionError(false); }
    catch { setSessionError(true); }
  }, [session]);
  function resetCheck() {
    checkId.current++;
    setChecking(false);
    setProblem(undefined);
    setMessage('');
    setJump(undefined);
  }
  function select(next: OpenScript, list = files) {
    if (active !== next.id && list.some(item => item.id === active)) {
      recent.current = [active, ...recent.current.filter(id => id !== active)];
    }
    if (expanded === 'preview') setExpanded(undefined);
    setSdk(false);
    setClosed(previous => previous.filter(tab => tab.file.id !== next.id));
    if (rendered && list.some(item => item.id === rendered.id)) snapshots.current.set(rendered.id, rendered);
    setRendered(snapshots.current.get(next.id));
    setStatus({pending:false});
    setSize('Fit');
    setSession({ files: list.some(item => item.id === next.id) ? list : [...list, next], active: next.id });
    setCursor({ line: 1, column: 1 });
    setConsoleOpen(false);
    resetCheck();
  }
  const storageNotice = storageError ? 'Cannot read saved scripts.' : sessionError ? 'Unsaved tabs cannot be restored.' : '';
  const create = (type: Project['type'], source?: string) => select(newScript(type, [...files, ...projects].map(p => p.name), source));
  const open = (p: Project) => select(files.find(item => item.id === p.id) ?? { ...p, baseline: p.source });
  const visual = file.type === 'Panel' && active === visualTab;
  const preview = rendered?.id === active ? rendered : undefined;
  const pending = (preview?.source ?? '') !== file.source;
  useEffect(() => {
    if (dialog?.mode !== 'publish' || dialog.thumbnail || dialog.file.id !== preview?.id ||
      !preview.source || dialog.file.source !== preview.source || pending || checking || status.pending || status.error || problem) return;
    const panel = previewHost.current?.querySelector<HTMLElement>('.eb-sample');
    if (!panel) return;
    let active = true;
    void previewThumbnail(panel).then(thumbnail => {
      if (active && thumbnail && validCover(thumbnail)) {
        setDialog(current => current === dialog ? { ...dialog, thumbnail } : current);
      }
    });
    return () => { active = false; };
  }, [dialog, preview, pending, checking, status.pending, status.error, problem]);
  const pendingRef = useRef(pending);
  useLayoutEffect(() => { pendingRef.current = pending; }, [pending]);
  function closeFiles(targets: OpenScript[], remember = true) {
    const ids = new Set(targets.map(item => item.id));
    if (remember) setClosed(previous => rememberClosed(previous, files, ids, projects));
    for (const target of targets) {
      snapshots.current.delete(target.id);
      if (target.source !== target.baseline) clearFailedSave(target.id);
    }
    recent.current = recent.current.filter(id => !ids.has(id));
    if (visualTab && ids.has(visualTab)) setVisualTab(undefined);
    const rest = files.filter(item => !ids.has(item.id));
    if (!ids.has(active)) setSession(old => ({ ...old, files: rest }));
    else {
      const previous = rest.find(other => other.id === recent.current[0]) ?? rest[Math.min(files.indexOf(file), rest.length - 1)];
      select(previous ?? newScript('Panel', projects.map(p => p.name)), rest);
    }
    setDialog(undefined);
  }
  function requestClose(targets: OpenScript[]) {
    const dirty = targets.filter(item => item.source !== item.baseline);
    if (dirty.length) setDialog({ mode: 'discard', files: targets, dirty });
    else closeFiles(targets);
  }
  function reopen() {
    const tab = closed[0];
    if (!tab) return;
    const saved = projects.find(item => item.id === tab.file.id);
    const restored = saved ? { ...tab.file, ...saved, baseline: saved.source } : tab.file;
    select(restored, insertTab(files, restored, tab.index));
  }
  function update(next: OpenScript) {
    setSession(old => ({ ...old, files: old.files.map(item => item.id === next.id ? next : item) }));
  }
  function openPublish({ id, type, name, section, source }: Project) {
    // Capture only the current code, never editor state (including the private baseline).
    // Keep the original version even if another tab publishes while the dialog is open.
    setDialog({ mode: 'publish', file: { id, type, name, section, source }, publication: published?.get(id) });
  }
  function projectAction(action: ProjectAction | 'pin', item: Project) {
    const tab = files.find(f => f.id === item.id);
    const saved = projects.find(p => p.id === item.id);
    const source = tab ?? item;
    switch (action) {
      case 'open': open(item); break;
      case 'pin':
        if (tab) setSession(old => ({ ...old, files: togglePinned(old.files, tab) }));
        break;
      case 'copy': void copy(source); break;
      case 'publish': openPublish(source); break;
      case 'rename': case 'move':
        setDialog({ mode: action, file: saved ?? source });
        break;
      case 'duplicate': {
        const duplicate = copyScript(source, [...files, ...projects]);
        const index = tab ? files.indexOf(tab) + 1 : files.length;
        select(duplicate, insertTab(files, duplicate, index));
        break;
      }
      case 'delete':
        setDialog({ mode: 'delete', file: saved ?? source, saved: !!saved,
          dirty: !!tab && tab.source !== tab.baseline, count: saved ? usageCount?.(saved) ?? 0 : 0 });
        break;
    }
  }
  async function save(item: Project, mode: EditMode) {
    const tab = files.find(f => f.id === item.id);
    const saved = projects.find(p => p.id === item.id);
    const metadata = mode === 'rename' || mode === 'move';
    if (saved && tab && saved.source !== tab.baseline && !metadata) {
      throw new Error('This script has changed since you opened it. Duplicate your draft to keep your edits.');
    }
    let changed: Awaited<ReturnType<Props['onSave']>> = undefined;
    try {
      if (!metadata || saved) changed = await onSave(item, metadata);
    } catch (reason) {
      if (metadata || !tab || item.source === tab.baseline) throw reason;
      const draft = { ...tab, ...item };
      update(draft);
      const recovered = keepFailedSave(draft);
      const error = reason instanceof Error ? reason.message : 'Could not save this script.';
      throw new Error(error + (recovered ? ' Draft kept in the Builder.' : ' Keep this tab open or copy your edits.'));
    }
    if (!metadata) clearFailedSave(item.id);
    if (tab) {
      if (metadata) update({ ...tab, name: item.name, section: item.section });
      else update({ ...tab, ...item, baseline: item.source });
    }
    if (changed?.size) {
      for (const id of changed.keys()) snapshots.current.delete(id);
      // Rebase clean tabs on renamed fields. A dirty tab keeps its original baseline
      // and is protected by the stale-source check on its next save.
      function synced(open: OpenScript) {
        return refreshCleanTab(open, changed?.get(open.id));
      }
      setSession(old => ({ ...old, files: old.files.map(synced) }));
      setRendered(old => old && changed.has(old.id) && files.find(f => f.id === old.id)?.source === old.source ? synced(old) : old);
    }
    setDialog(undefined);
    setMessage(mode === 'move' ? 'Category updated.' : mode === 'rename' ? 'Script renamed.' :
      item.type === 'Panel' ? 'Saved to Apps.' : item.type === 'Metric' ? 'Saved to the dashboard Screener.' : 'Saved to My Scripts and Chart indicators.');
  }
  async function deleteScript(target: Extract<Dialog, { mode: 'delete' }>) {
    if (target.saved) {
      if (!onDelete) throw new Error('Cannot delete saved scripts right now.');
      if ((usageCount?.(target.file) ?? 0) !== target.count) throw new Error('Dashboard usage changed. Cancel and check again.');
      await onDelete(target.file);
      clearFailedSave(target.file.id);
    }
    setClosed(previous => previous.filter(tab => tab.file.id !== target.file.id));
    closeFiles(files.filter(tab => tab.id === target.file.id), false);
    setMessage(target.saved ? 'Script deleted.' : 'Draft discarded.');
  }
  async function copy(item: Project) {
    try {
      await navigator.clipboard.writeText(item.source);
      setMessage('Code copied.');
    } catch {
      open(item);
      setMessage('Select the code and press Ctrl+C to copy.');
    }
  }
  const saveAction = () => {
    const current = projects.find(p => p.id === file.id);
    setDialog({ mode: 'save', file: current ? { ...file, section: current.section } : file });
  };
  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (dialog || event.defaultPrevented || document.querySelector('.eb-builder dialog[open], .eb-builder .action-menu')) return;
      if (event.key === 'Escape') {
        if (sdk) setSdk(false);
        else if (expanded) setExpanded(undefined);
        else setConsoleOpen(false);
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveAction();
      } else if (event.key === 'Tab' && files.length > 1) {
        event.preventDefault();
        const index = files.indexOf(file) + (event.shiftKey ? -1 : 1);
        select(files[(index + files.length) % files.length]);
      } else if (event.shiftKey && event.key.toLowerCase() === 't' && closed.length) {
        event.preventDefault();
        reopen();
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  });
  const report = useCallback((result: RuntimeStatus) => {
    setStatus(result);
    if (pendingRef.current) return;
    if (result.error) {
      const match = /(?:line|linha)\s+(\d+)/i.exec(result.error);
      setProblem({line: Number(match?.[1] ?? 1), column: 1, message: result.error});
      setMessage('1 error');
      setConsoleOpen(true);
    } else {
      setProblem(undefined);
      setMessage(result.pending ? 'Running…' : 'Ready');
    }
  }, []);
  const run = useCallback(async (manual = true, script = file) => {
    const request = ++checkId.current;
    setChecking(true);
    const result = await checkSource(script);
    if (request !== checkId.current) return;
    setChecking(false);
    setProblem(result);
    if (manual) {
      setSdk(false);
      setExpanded(value => value === 'editor' ? undefined : value);
    }
    setMessage(result ? '1 error' : 'Preview updated');
    if (result) setConsoleOpen(true);
    else {
      setStatus({pending:false});
      setRendered(script);
      setRevision(v => v + 1);
    }
  }, [file]);
  useEffect(() => {
    if (visual || !auto || !pending || !file.source.trim()) return;
    const timer = setTimeout(() => void run(false), 600);
    return () => clearTimeout(timer);
  }, [auto, pending, file, run, visual]);
  function expandButton(pane: Pane) {
    const label = expanded === pane ? 'Restore split view' : 'Maximize ' + pane;
    return <button aria-label={label} title={label} onClick={() => setExpanded(expanded === pane ? undefined : pane)}>
      <Icon name={expanded === pane ? 'restore' : 'expand'} />
    </button>;
  }
  const cancel = () => setDialog(undefined);
  return <section className="eb-builder" aria-label="Code workspace">
    <div className="eb-workbench">
      <BuilderStart projects={projects} files={files} onNew={create} onOpen={open} onProjectAction={projectAction}
        notice={storageNotice} sdk={sdk} onSdk={() => { setSdk(!sdk); if (expanded === 'editor') setExpanded(undefined); }}/>
      <div className="eb-body" data-expanded={expanded}>
        <section className="grid-panel eb-pane eb-left" aria-label="Editor" style={{ flexBasis: ratio + '%' }}>
          <header className="grid-panel-header eb-head">
            <div className="eb-modes" role="group" aria-label="Editing mode">
              <button type="button" aria-label="Code" aria-pressed={!visual} onClick={() => setVisualTab(undefined)}>
                Code<span> editor</span>
              </button>
              {file.type === 'Panel' && <button type="button" aria-label="Visual" title="Visual builder preview"
                aria-pressed={visual} onClick={() => { setVisualTab(active); setSdk(false); }}>
                Visual
              </button>}
            </div>
            <div className="eb-spacer" />
            <button type="button" className="eb-publish" aria-label="Publish" title="Publish to Public Library"
              onClick={() => openPublish(file)}>
              <svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 12V2M5.5 5.5 9 2l3.5 3.5M2 11v4h14v-4"/></svg>
              <span>Publish</span>
            </button>
            <button className="eb-copy" aria-label="Copy code" title="Copy code" onClick={() => void copy(file)}><Icon name="copy" size={13} /><span>Copy</span></button>
            {expandButton('editor')}
          </header>
          <BuilderToolbar visual={visual} auto={auto} toggleAuto={() => setAuto(!auto)} sdk={sdk} onSdk={() => { setSdk(!sdk); if (expanded === 'editor') setExpanded(undefined); }}
            onNew={create}
            onSave={saveAction} onRun={() => void run()} checking={checking} settings={view} onView={patch => setView(old => ({ ...old, ...patch }))}
            onReset={() => { setView(defaultView); setExpanded(undefined); setSdk(false); setRatio(defaultSplit); setConsoleOpen(false); }} >
            <BuilderTabs files={files} active={active} onSelect={select} onClose={requestClose}
              onReorder={ordered => setSession(old => ({ ...old, files: ordered }))}
              onAction={projectAction} onReopen={reopen} canReopen={!!closed.length}/>
          </BuilderToolbar>
          {visual && <div className="eb-placeholder">
            <Icon name="Panel" size={20}/>
            <strong>Visual builder</strong>
            <p>Visual editing is not available yet. You can edit this panel in Code.</p>
            <button type="button" onClick={() => setVisualTab(undefined)}>Back to code</button>
          </div>}
          <div className="eb-code-workspace" hidden={visual}>
            <div className="eb-editor">
              <SourceEditor documentId={active} openFiles={files} kind={file.type} value={file.source} {...view} problem={problem} jump={jump}
                onChange={source => { update({ ...file, source }); resetCheck(); }}
                onRun={source => void run(true, { ...file, source })} onSave={saveAction}
                onCursor={(line, column) => setCursor({ line, column })} />
            </div>
            <footer className="eb-status">
              <button onClick={() => setConsoleOpen(!consoleOpen)} aria-expanded={consoleOpen} aria-label="Console">
                <Icon name="terminal" size={15}/>Console<Icon name={consoleOpen ? 'down' : 'up'} size={12}/>
              </button>
              <span className="eb-divider"/>
              <span className="eb-message" role="status" data-error={!!problem || !!storageNotice}>
                <Icon name={problem || storageNotice ? 'error' : 'check'} size={14} />
                {storageNotice || message || (pending ? 'Changes pending · Run' : status.pending ? 'Running…' : preview ? 'Preview' : 'Ready')}
              </span>
              <div className="eb-spacer" />
              <span className="eb-coords">Ln {cursor.line}, Col {cursor.column}</span>
              <span className="eb-language">{file.type === 'Panel' ? 'JSX' : file.type === 'Metric' ? 'Formula' : 'Pine'}</span>
              <span className="eb-divider"/>
              <button title="Open SDK reference" onClick={() => { setSdk(true); if (expanded === 'editor') setExpanded(undefined); }}>Eagle SDK 2.9.0</button>
            </footer>
            {consoleOpen && <div className="eb-console" aria-label="Console output">
              {problem ? <button onClick={() => {
                setExpanded(undefined);
                setJump({ line: problem.line, column: problem.column, id: Date.now() });
              }}><Icon name="error"/>Line {problem.line}, column {problem.column} · {problem.message}</button>
                : <p>{status.logs?.join('\n') || message || (pending ? 'Run the script to update the preview.' : 'No console output.')}</p>}
            </div>}
          </div>
        </section>
        {!expanded && <Splitter value={ratio} change={setRatio} reset={defaultSplit} />}
        <section className="grid-panel eb-pane eb-right" aria-label={sdk ? 'SDK reference' : 'Preview'}>
          <header className="grid-panel-header eb-head">
            <h2><span>{sdk ? 'SDK Reference' : 'Preview'}</span></h2>
            <div className="eb-spacer" />
            {sdk ? <button aria-label="Close SDK" title="Back to preview" onClick={() => setSdk(false)}><Icon name="close"/></button> : <>
              {pending && <small className="eb-stale">Pending</small>}
              <select className="eb-size" aria-label="Preview size" title="Preview size" value={size} onChange={event => setSize(event.target.value)}>
                {['Fit', '360 × 280', '640 × 420', '960 × 600', 'Custom'].map(item =>
                  <option key={item} value={item} disabled={item === 'Custom'}>{item === 'Fit' || item === 'Custom' ? item + ' ' + dimensions : item}</option>)}
              </select>
              <button aria-label="Reset preview" title="Reset preview" onClick={() => { setSize('Fit'); setReset(v => v + 1); }}><Icon name="reset" size={13}/></button>
            </>}
            {expandButton('preview')}
          </header>
          <div className="eb-output">
            {sdk && <SdkReference kind={file.type}/>}
            <div className="eb-preview-host" ref={previewHost} hidden={sdk}><Preview key={active + ':' + reset} revision={revision} file={file}
              code={preview?.source ?? ''} report={report} projects={projects} size={size} setSize={setSize} setDimensions={setDimensions}
              run={() => void run()}/></div>
          </div>
        </section>
      </div>
    </div>
    {dialog && (dialog.mode === 'publish' ?
      <PublishDialog file={dialog.file} author={author} thumbnail={dialog.thumbnail}
        publication={dialog.publication} onCancel={cancel}
        onPublish={!onPublish ? undefined : async request => {
          const version = await onPublish(request);
          const saved = projects.some(p => p.id === request.file.id && p.source === request.file.source);
          setDialog(undefined);
          setMessage('Published v' + version + (saved ? ' to the local library.' : ' · Save privately to keep it in My scripts.'));
        }}/> :
      dialog.mode === 'discard' ?
        <ConfirmScriptDialog title="Unsaved changes" action="Discard changes" onCancel={cancel}
          onConfirm={() => closeFiles(dialog.files)}>
          <p>Discard your edits to {dialog.dirty.map(item => item.name).join(', ')}?</p>
        </ConfirmScriptDialog> :
      dialog.mode === 'delete' ?
        <ConfirmScriptDialog title={dialog.saved ? 'Delete script' : 'Discard draft'} action={dialog.saved ? 'Delete' : 'Discard draft'}
          onCancel={cancel} onConfirm={() => deleteScript(dialog)}>
          <p>{dialog.saved ? 'Delete' : 'Discard'} <strong>{dialog.file.name}</strong>?</p>
          {dialog.saved && dialog.file.type === 'Panel' && <p>This removes the panel from Add Apps{dialog.count
            ? ' and ' + dialog.count + (dialog.count === 1 ? ' dashboard' : ' dashboards') : ''}.</p>}
          {dialog.saved && dialog.file.type === 'Metric' && dialog.count > 0 && <p>This removes the metric from {dialog.count} linked {dialog.count === 1 ? 'dashboard' : 'dashboards'}.</p>}
          {dialog.saved && dialog.file.type === 'Indicator' && <p>This removes the indicator from Chart, favorites and templates{dialog.count
            ? ' and ' + dialog.count + (dialog.count === 1 ? ' dashboard' : ' dashboards') : ''}.</p>}
          {dialog.saved && dialog.dirty && <p>Unsaved changes will also be lost.</p>}
          {published?.has(dialog.file.id) && <p>The published version stays in the Public Library.</p>}
          <p>This cannot be undone.</p>
        </ConfirmScriptDialog> :
        <ScriptDialog file={dialog.file} mode={dialog.mode} onCancel={cancel} save={item => save(item, dialog.mode)}/>)}
  </section>;
}
