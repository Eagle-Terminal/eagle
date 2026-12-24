import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { hasAccessSession } from '../eagleFetch.ts';
import { ActionMenu } from '../ActionMenu.tsx';
import { WatchActionIcon } from '../dashboard/WatchActionIcon.tsx';
import { APP_SECTIONS, sectionLabel } from '../dashboard/catalog.ts';
import { MAX_NAME_LENGTH } from '../workspace.ts';
import { Icon } from './BuilderToolbar.tsx';
import { PublishTags, PublishThumbnail, publishThumbnail, type CustomThumbnail } from './PublishFields.tsx';
import { PublishOverview } from './PublishOverview.tsx';
import { PublishPreview } from './PublishPreview.tsx';
import { newPublishDraft, type PublishDraft } from './publishDraft.ts';
import type { PublishedDraft, PublishRequest } from './library/libraryStore.ts';
import type { Project } from './scripts.ts';
import './script-dialog.css';
import './publish-dialog.css';

const paths = {
  folder: 'M3 5h7l2 2h9v12H3z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  shield: 'M12 3 4 6v5q0 6 8 10 8-4 8-10V6zM9 12l2 2 4-5',
};

function DialogIcon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}

export function ScriptModal({ label, onCancel, busy, native, children }: {
  label: string; onCancel: () => void; busy?: boolean; native?: boolean; children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    el.querySelector<HTMLInputElement>('input[type=text]')?.select();
    return () => el.close?.();
  }, []);
  return <dialog ref={box} className={native ? 'panel-settings eb-script-dialog eb-project-dialog' : 'eb-dialog eb-script-dialog'} aria-label={label}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    {children}
  </dialog>;
}

export function ProjectHeader({ title, onCancel, busy }: { title: string; onCancel: () => void; busy?: boolean }) {
  return <header className="grid-panel-header">
    <h2><span>{title}</span></h2>
    <button className="market-compact-button" type="button" onClick={onCancel} disabled={busy} aria-label="Close">
      <Icon name="close" size={14}/>
    </button>
  </header>;
}

export function CategoryField({ library, value, change }: {
  library?: boolean; value: Project['section']; change: (section: Project['section']) => void;
}) {
  const id = useId();
  const label = library ? 'Library category' : 'App category';
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!anchor || !menu.current) return;
    menu.current.style.width = anchor.offsetWidth + 'px';
    // Let ActionMenu finish opening its popover before moving focus to the current choice.
    queueMicrotask(() => menu.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({ preventScroll: true }));
  }, [anchor]);

  function dismiss() {
    setAnchor(undefined);
    anchor?.focus({ preventScroll: true });
  }
  return <div className="eb-category-field" onKeyDownCapture={event => {
    // Escape dismisses the menu before the surrounding modal.
    if (anchor && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }}>
    <label htmlFor={id}>{library ? 'Category' : 'Add Apps category'}</label>
    <button id={id} type="button" className="eb-category" aria-label={label} value={value}
      aria-haspopup="menu" aria-expanded={!!anchor} title={sectionLabel(value)}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setAnchor(event.currentTarget);
        }
      }}>
      <DialogIcon name="folder"/><span>{sectionLabel(value)}</span><Icon name="down"/>
    </button>
    {anchor && <ActionMenu anchor={anchor} menuRef={menu} label={label + ' options'} onClose={() => setAnchor(undefined)}>
      {APP_SECTIONS.map(section => <button key={section} type="button" role="menuitemradio" tabIndex={-1}
        aria-checked={section === value} onClick={() => { change(section); dismiss(); }}>
        {sectionLabel(section)}
      </button>)}
    </ActionMenu>}
  </div>;
}

export type EditMode = 'save' | 'rename' | 'move';

export function ScriptDialog({ file, mode, onCancel, save }: {
  file: Project; mode: EditMode; onCancel: () => void; save: (item: Project) => Promise<void>;
}) {
  const [name, setName] = useState(file.name);
  const [section, setSection] = useState(file.section);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = mode === 'save';
  const action = saving ? 'Save' : mode === 'rename' ? 'Rename' : 'Move';
  const title = mode === 'move' ? 'Move to category' : action + ' ' + file.type.toLowerCase();
  return <ScriptModal native={saving} label={mode === 'save' ? 'Save script' : title} onCancel={onCancel} busy={busy}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!name.trim() || busy) return;
      setBusy(true);
      try { await save({ id: file.id, type: file.type, source: file.source, name: name.trim(), section }); }
      catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this script.'); setBusy(false); }
    }}>
      {saving ? <ProjectHeader title={title} onCancel={onCancel} busy={busy}/> :
      <header><Icon name={file.type} size={17}/>{title}
        <button type="button" onClick={onCancel} disabled={busy} aria-label="Close"><Icon name="close"/></button>
      </header>}
      {mode === 'move' ? <p>{name}</p> : <label>{file.type === 'Metric' ? 'Field name' : 'Name'}
        <input type="text" aria-label="App name" value={name} onChange={event => setName(event.target.value)}
          required maxLength={file.type === 'Metric' ? 32 : MAX_NAME_LENGTH} />
      </label>}
      {file.type === 'Panel' && saving && <CategoryField value={section} change={setSection}/>}
      {file.type === 'Panel' && mode === 'move' && <label>Add Apps category
        <span className="eb-category">
          <DialogIcon name="folder"/>
          <select aria-label="App category" value={section} onChange={e => setSection(e.target.value as Project['section'])}>
            {APP_SECTIONS.map(s => <option key={s} value={s}>{sectionLabel(s)}</option>)}
          </select>
          <Icon name="down"/>
        </span>
      </label>}
      {saving && file.type !== 'Panel' && <p>{file.type === 'Metric' ? 'Available in the current dashboard’s Screener.' : 'Available in My Scripts and Chart indicators on this browser.'}</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        {saving && <span className="eb-personal"><DialogIcon name="lock" size={15}/>Only you</span>}
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="eb-primary" type="submit" disabled={!name.trim() || busy}>
          {saving && <Icon name="save" size={13}/>}{action}
        </button>
      </footer>
    </form>
  </ScriptModal>;
}

type Confirmation = {
  title: string; action: string; children: ReactNode; onCancel: () => void; onConfirm: () => void | Promise<void>;
};
export function ConfirmScriptDialog({ title, action, children, onCancel, onConfirm }: Confirmation) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <ScriptModal label={title} onCancel={onCancel} busy={busy}>
    <header><Icon name="error" size={17}/>{title}
      <button type="button" onClick={onCancel} disabled={busy} aria-label="Close"><Icon name="close"/></button>
    </header>
    {children}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" disabled={busy} className="eb-discard" onClick={async () => {
        setBusy(true);
        try { await onConfirm(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not complete the action.'); setBusy(false); }
      }}>{action}</button>
    </footer>
  </ScriptModal>;
}

const tabs = ['General', 'Overview', 'Preview'] as const;
type PublishTab = typeof tabs[number];

export function PublishDialog({ file, author, thumbnail, publication, onPublish, onCancel }: {
  file: Project; author?: string; thumbnail?: string; onCancel: () => void;
  publication?: PublishedDraft; onPublish?: (request: PublishRequest) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => publication?.draft ?? newPublishDraft(file));
  const [custom, setCustom] = useState<CustomThumbnail | undefined>(publication?.thumbnail);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const image = typeof custom === 'string' ? custom : custom ? previewUrl : thumbnail;
  // Keep the file in the draft and renew its URL when the terminal is shown again.
  useLayoutEffect(() => {
    if (!custom || typeof custom === 'string') return;
    const url = URL.createObjectURL(custom);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [custom]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, select] = useState<PublishTab>('General');
  const creator = author?.trim() || 'You';
  const id = useId();
  const panel = (name: PublishTab) => ({
    id: id + name, role: 'tabpanel', 'aria-labelledby': id + 'tab-' + name, hidden: tab !== name, inert: busy,
  });
  const change = (patch: Partial<PublishDraft>) => {
    setError('');
    setDraft(value => ({ ...value, ...patch }));
  };
  const missing = !onPublish ? 'Publishing is unavailable in this preview.'
    : !file.source.trim() ? 'Add code before publishing.'
    : !draft.name.trim() ? 'Enter a public name in General.'
    : !draft.description.trim() ? 'Add a description in Overview.' : '';
  async function submit() {
    if (busy || missing || !onPublish) return;
    setBusy(true);
    setError('');
    try {
      const cover = await publishThumbnail(custom, thumbnail);
      await onPublish({
        file, thumbnail: cover, expectedVersion: publication?.version, note: note.trim() || undefined,
        draft: { ...draft, name: draft.name.trim(), description: draft.description.trim(),
          legend: draft.legend.filter(item => item.name.trim() || item.description.trim()),
          sections: draft.sections.filter(item => item.title.trim() || item.body.trim()) },
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not publish. Try again.');
    } finally { setBusy(false); }
  }

  return <ScriptModal native label="Publish to Public Library" onCancel={onCancel} busy={busy}>
    <ProjectHeader title={publication ? 'Update publication · Current v' + publication.version : 'Publish to Public Library'}
      onCancel={onCancel} busy={busy}/>
    <div className="eb-publish-meta">
      <Icon name={file.type} size={14}/>{file.type}
      <span className="eb-divider"/>
      <strong title={draft.name}>{draft.name.trim() || file.name}</strong>
      <span className="eb-divider"/>
      <span>Author</span><strong title={creator}>{creator}</strong>
      <span className="eb-pub-access">
        {draft.protected ? <DialogIcon name="shield" size={14}/> : <Icon name="code" size={15}/>}
        {draft.protected ? 'Protected source' : 'Open source'}
      </span>
    </div>
    <div className="eb-pub-tabs" role="tablist" aria-label="Publication settings" inert={busy}>
      {tabs.map((name, index) => <button key={name} type="button" role="tab" id={id + 'tab-' + name}
        aria-controls={id + name} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
        onClick={() => select(name)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
            event.key === 'ArrowRight' ? (index + 1) % tabs.length :
            event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : -1;
          if (next < 0) return;
          event.preventDefault();
          select(tabs[next]);
          document.getElementById(id + 'tab-' + tabs[next])?.focus();
        }}>{name}</button>)}
    </div>
    <div {...panel('General')}>
      <div className="eb-publish-details">
        <div className="eb-publish-fields">
          <label>Public name
            <input type="text" aria-label="Public name" value={draft.name} required maxLength={MAX_NAME_LENGTH}
              onChange={event => change({ name: event.target.value })}/>
          </label>
          <CategoryField library value={draft.section} change={section => change({ section })}/>
          <PublishTags tags={draft.tags} setTags={tags => change({ tags })}/>
        </div>
        <PublishThumbnail image={image} custom={custom} setCustom={image => { setCustom(image); setError(''); }}/>
      </div>
      <div role="radiogroup" aria-label="Source code access" className="eb-source-options">
        <label>
          <input type="radio" name="source-access" value="open" checked={!draft.protected} disabled={!!publication}
            onChange={() => change({ protected: false })} aria-labelledby="eb-open-source" aria-describedby="eb-open-description"/>
          <Icon name="code" size={19}/>
          <span><strong id="eb-open-source">Open source</strong>
            <small id="eb-open-description">Anyone can view and copy the code.</small></span>
        </label>
        <label>
          <input type="radio" name="source-access" value="protected" checked={draft.protected} disabled={!!publication}
            onChange={() => change({ protected: true })} aria-labelledby="eb-protected-source" aria-describedby="eb-protected-description"/>
          <DialogIcon name="shield" size={19}/>
          <span><strong id="eb-protected-source">Protected source</strong>
            <small id="eb-protected-description">{hasAccessSession() ? 'Only you can run or install this version.' : 'Hidden from readers in the UI. Stored on this device.'}</small></span>
        </label>
      </div>
    </div>
    <div {...panel('Overview')}>
      <PublishOverview draft={draft} type={file.type} change={change} note={note}
        changeNote={publication ? value => { setNote(value); setError(''); } : undefined}/>
    </div>
    <div {...panel('Preview')} tabIndex={0}>
      {tab === 'Preview' && <PublishPreview draft={draft} type={file.type} author={creator} thumbnail={image}/>}
    </div>
    <footer style={error ? { height: 'auto', minHeight: 22 } : undefined}>
      <span id="eb-publish-notice" aria-live="polite">
        {error ? <span role="alert">{error}</span> : missing || (busy ? 'Publishing…' :
          (hasAccessSession() ? 'Visible to members' : 'Local only') + ' · Access is fixed on first publish.')}
      </span>
      <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="button" className="eb-primary" aria-describedby="eb-publish-notice" disabled={!!missing || busy}
        onClick={submit}>
        <WatchActionIcon kind="share"/>{publication ? 'Publish update' : 'Publish'}
      </button>
    </footer>
  </ScriptModal>;
}
