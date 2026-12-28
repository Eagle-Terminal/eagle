import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { APP_SECTIONS, sectionLabel } from '../dashboard/catalog.ts';
import { MAX_NAME_LENGTH } from '../workspace.ts';
import { Icon } from './BuilderToolbar.tsx';
import type { Project } from './scripts.ts';
import './script-dialog.css';

const paths = {
  folder: 'M3 5h7l2 2h9v12H3z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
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
      {saving && <p>Available in Public Library · Saved and {file.type === 'Metric' ? 'Screener' : file.type === 'Panel' ? 'Apps' : 'Chart indicators'}.</p>}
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
