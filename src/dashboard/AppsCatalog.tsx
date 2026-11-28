import { useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { MAX_NAME_LENGTH } from '../workspace.ts';
import { APP_SECTIONS } from './catalog.ts';
import type { AppSection, CatalogApp, CatalogEntry } from './catalog.ts';

export function AppsCatalog({ apps, dragging, onAdd, onCreate, onDragStart, onDragEnd, onClose }: {
  apps: CatalogApp[];
  dragging: boolean;
  onAdd: (app: CatalogApp) => void;
  onCreate: (app: CatalogEntry) => Promise<boolean>;
  onDragStart: (event: DragEvent<HTMLButtonElement>, app: CatalogApp) => void;
  onDragEnd: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<AppSection[]>([]);
  const [creating, setCreating] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const term = query.trim().toLocaleLowerCase();

  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [onClose]);

  function finishCreate(section?: AppSection) {
    setCreating(false);
    if (section) {
      setQuery('');
      setExpanded(current => current.includes(section) ? current : [...current, section]);
    }
    createButton.current?.focus();
  }

  return <aside id="apps-catalog" className="workspace-dropdown apps-catalog" role="dialog" aria-label="Add Apps"
    data-dragging={dragging || undefined}>
    <div className="search-row">
      <label htmlFor="apps-search">Search</label>
      <input ref={search} id="apps-search" type="search" autoComplete="off" value={query} onChange={event => {
        setQuery(event.target.value);
        if (event.target.value.trim()) setExpanded(APP_SECTIONS.slice());
      }} />
    </div>
    <div className="dropdown-content apps-catalog-sections">
      {APP_SECTIONS.map((section, index) => {
        const categoryMatches = section.toLocaleLowerCase().includes(term);
        const matches = apps.filter(app => app.section === section && (categoryMatches || app.name.toLocaleLowerCase().includes(term)));
        const open = expanded.includes(section);
        const itemsId = `apps-section-${index}`;
        if (term && !categoryMatches && matches.length === 0) return null;
        return <section key={section}>
          <h2 className="section-heading apps-section-heading">
            <button type="button" aria-expanded={open} aria-controls={itemsId}
              onClick={() => setExpanded(current => current.includes(section) ? current.filter(item => item !== section) : [...current, section])}>
              {section}
              <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="m3.6 3.75 2.4 4.1 2.4-4.1" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
              </svg>
            </button>
          </h2>
          <div id={itemsId} hidden={!open}>
            {matches.map(app => <button key={app.kind} type="button" className="dashboard-link apps-catalog-item" draggable
              onClick={() => onAdd(app)} onDragStart={event => onDragStart(event, app)} onDragEnd={onDragEnd}>{app.name}</button>)}
          </div>
        </section>;
      })}
      {term && !APP_SECTIONS.some(section => section.toLocaleLowerCase().includes(term)) &&
        !apps.some(app => app.name.toLocaleLowerCase().includes(term)) && <p className="empty-list">Nenhuma caixa encontrada.</p>}
    </div>
    <div className="apps-catalog-footer">
      {creating && <CreateCatalogApp onCreate={onCreate} onFinish={finishCreate} />}
      <button ref={createButton} type="button" className="section-heading apps-create-button" aria-expanded={creating}
        onClick={() => setCreating(value => !value)}>＋ Criar caixa</button>
    </div>
  </aside>;
}

function CreateCatalogApp({ onCreate, onFinish }: {
  onCreate: (app: CatalogEntry) => Promise<boolean>;
  onFinish: (section?: AppSection) => void;
}) {
  const [section, setSection] = useState<AppSection>('CORE');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (saving || !value) return;
    setSaving(true);
    const saved = await onCreate({ kind: `custom:${crypto.randomUUID()}`, name: value, section });
    if (saved && input.current?.isConnected) onFinish(section);
    else {
      setSaving(false);
      setError(!saved);
    }
  }

  return <form className="create-form" aria-label="Criar caixa" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onFinish();
    }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label="Nome da caixa" placeholder="Nome da caixa" maxLength={MAX_NAME_LENGTH} required value={name}
        onChange={event => { setName(event.target.value); setError(false); }} />
      <select aria-label="Seção da caixa" value={section} onChange={event => setSection(event.target.value as AppSection)}>
        {APP_SECTIONS.map(item => <option key={item}>{item}</option>)}
      </select>
      <button type="submit" className="create-submit" disabled={saving || !name.trim()}>Criar</button>
    </div>
    {error && <p className="form-error" role="alert">Já existe uma caixa com esse nome.</p>}
  </form>;
}
