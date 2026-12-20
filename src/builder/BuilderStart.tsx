import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu, MoreActionsButton, contextMenuHandlers, type MenuAnchor } from '../ActionMenu.tsx';
import { SearchField, normalizeSearch } from '../dashboard/SearchField.tsx';
import { WatchActionIcon } from '../dashboard/WatchActionIcon.tsx';
import { Icon } from './BuilderToolbar.tsx';
import { SidebarGroup } from './SidebarGroup.tsx';
import { kinds, suggestKind } from './scripts.ts';
import type { Kind, OpenScript, Project } from './scripts.ts';
import './builder-start.css';

const hint: Record<Kind, string> = {
  Panel: 'Combine charts, tables and data.',
  Indicator: 'Plot a study on a price chart.',
  Metric: 'Calculate a field for the Screener.',
};

const projectActions = ['open', 'rename', 'duplicate', 'move', 'copy', 'publish', 'delete'] as const;
export type ProjectAction = typeof projectActions[number];

const menuItems = {
  open: { label: 'Open', icon: <WatchActionIcon kind="note"/> },
  rename: { label: 'Rename', icon: <WatchActionIcon kind="edit"/> },
  duplicate: { label: 'Duplicate', icon: <WatchActionIcon kind="duplicate"/> },
  move: { label: 'Move to category', icon: <WatchActionIcon kind="move"/> },
  copy: { label: 'Copy code', icon: <Icon name="code" size={12}/> },
  publish: { label: 'Publish', icon: <WatchActionIcon kind="share"/> },
  delete: { label: 'Delete', icon: <WatchActionIcon kind="delete"/> },
};

function ScriptRow({
  name, saved, actions, onAction, onOpen, children,
}: {
  name: string; saved: boolean;
  actions: readonly ProjectAction[]; onAction: (action: ProjectAction) => void; onOpen: () => void; children: React.ReactNode;
}) {
  const [menu, setMenu] = useState<MenuAnchor>();
  return <div className="eb-script-entry">
    <button type="button" className="eb-script-row" aria-label={'Open ' + name}
      {...contextMenuHandlers(setMenu)} onClick={() => { setMenu(undefined); onOpen(); }}>
      {children}
    </button>
    <MoreActionsButton label={'Script options for ' + name} expanded={!!menu}
      onClick={event => setMenu(menu ? undefined : { anchor: event.currentTarget })}/>
    {menu && <ActionMenu {...menu} alignEnd label={'Script actions for ' + name} onClose={() => setMenu(undefined)}>
      {actions.map(action => <button key={action} type="button" role="menuitem" tabIndex={-1}
        className={action === 'delete' ? 'menu-delete' : undefined}
        onClick={() => {
          setMenu(undefined);
          menu.anchor.focus({ preventScroll: true });
          onAction(action);
        }}>
        {menuItems[action].icon}
        {action === 'delete' && !saved ? 'Discard draft' : menuItems[action].label}
      </button>)}
    </ActionMenu>}
  </div>;
}

function PasteScript({ initial, onOpen, onClose }: {
  initial: string; onOpen: (type: Kind, code: string) => void; onClose: () => void;
}) {
  const [source, setSource] = useState(initial);
  const [choice, setChoice] = useState<Kind>();
  const kind = choice ?? suggestKind(source);
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = box.current!;
    if (node.showModal) node.showModal();
    else node.open = true;
    node.querySelector('textarea')?.focus();
    return () => node.close?.();
  }, []);
  return <dialog ref={box} aria-label="Paste code" className="eb-dialog eb-paste"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); if (source.trim()) { onClose(); onOpen(kind, source); } }}>
      <header><Icon name="paste" />Paste code<button type="button" onClick={onClose} aria-label="Cancel paste"><Icon name="close"/></button></header>
      <textarea aria-label="Script to import" placeholder="Paste your panel, Pine indicator or formula here" spellCheck={false}
        value={source} onChange={event => setSource(event.target.value)} />
      <label>Script type
        <select value={kind} aria-label="Script type" onChange={event => setChoice(event.target.value as Kind)}>
          {kinds.map(item => <option key={item}>{item}</option>)}
        </select>
      </label>
      <p>Opens a new draft. You can review the code before saving.</p>
      <footer>
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="eb-primary" type="submit" disabled={!source.trim()}>Open in editor</button>
      </footer>
    </form>
  </dialog>;
}

type StartProps = {
  files: OpenScript[]; projects: Project[]; notice: string;
  onNew: (type: Kind, source?: string) => void; onOpen: (project: Project) => void;
  onProjectAction: (action: ProjectAction, item: Project) => void;
  sdk: boolean; onSdk: () => void;
};

export function BuilderStart({ files, projects, notice, onNew, onOpen, onProjectAction, sdk, onSdk }: StartProps) {
  const [paste, setPaste] = useState<string>();
  const [query, setQuery] = useState('');
  const saved = new Set(projects.map(p => p.id));
  const drafts = files.filter(f => f.source !== f.baseline || !saved.has(f.id));
  const draftIds = new Set(drafts.map(f => f.id));
  const personal = [...drafts, ...projects.filter(p => !draftIds.has(p.id)).reverse()];
  const search = normalizeSearch(query);
  const mine = personal.filter(f => normalizeSearch(f.name + ' ' + f.type).includes(search));

  useEffect(() => {
    function importText(event: ClipboardEvent) {
      if (paste !== undefined || sdk || event.defaultPrevented ||
          (event.target as Element | null)?.closest?.('input,textarea,[contenteditable=true]')) return;
      const text = event.clipboardData?.getData('text/plain');
      if (text?.trim()) { event.preventDefault(); setPaste(text); }
    }
    window.addEventListener('paste', importText);
    return () => window.removeEventListener('paste', importText);
  }, [paste, sdk]);

  const personalGroup = <SidebarGroup title="My scripts" count={mine.length}>
    {mine.map(item => <ScriptRow key={item.id} name={item.name} saved={saved.has(item.id)} onOpen={() => onOpen(item)}
      actions={projectActions.filter(action => action !== 'move' || (item.type === 'Panel' && saved.has(item.id)))}
      onAction={action => onProjectAction(action, item)}>
      <Icon name={item.type} size={14} /><span>{item.name}</span>
      <small>{draftIds.has(item.id) ? 'Draft' : item.type}</small>
    </ScriptRow>)}
    {!mine.length && <p className="eb-library-note">{search ? 'No matching scripts.' : 'Your saved scripts and drafts appear here.'}</p>}
  </SidebarGroup>;
  return <div className="eb-start">
    <aside className="eb-browser" aria-label="Start building">
      <section className="grid-panel eb-create">
        <header className="grid-panel-header"><h2><span>Start here</span></h2>
          <button type="button" className="eb-guide" aria-label="SDK" onClick={onSdk} aria-pressed={sdk}>
            <Icon name="book" size={13} />SDK guide
          </button>
        </header>
        <div className="eb-create-choices">
          {kinds.map(kind => <button key={kind} onClick={() => onNew(kind)} aria-label={'New ' + kind.toLowerCase()}>
            <Icon name={kind} size={17}/><span>New {kind.toLowerCase()}<small>{hint[kind]}</small></span>
            <Icon name="right" size={13}/>
          </button>)}
        </div>
      </section>
      <div className="grid-panel eb-library">
        <header className="grid-panel-header"><h2><span>Scripts</span></h2></header>
        <SearchField label="Search scripts" placeholder="Search scripts" value={query} onChange={setQuery}/>
        <div className="eb-library-list" key={search ? 'search' : 'all'}>
          {personalGroup}
        </div>
      </div>
      {notice && <p className="eb-library-note" role="alert">{notice}</p>}
    </aside>
    {paste !== undefined && <PasteScript initial={paste} onOpen={onNew} onClose={() => setPaste(undefined)} />}
  </div>;
}
