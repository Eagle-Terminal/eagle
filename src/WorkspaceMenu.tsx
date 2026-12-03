import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { DashboardSection } from './Dashboards.tsx';
import { SearchField } from './dashboard/SearchField.tsx';
import { DeleteForm, NameForm } from './WorkspaceForms.tsx';
import { activeFolder, hasName, isFixedFolder } from './workspace.ts';
import type { LocatedDashboard, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

type Editor =
  | { kind: 'folder-name'; id?: string }
  | { kind: 'folder-delete'; id: string; anchor: HTMLButtonElement }
  | { kind: 'dashboard' };

export function WorkspaceMenu({ state, allItems, apply, panel, brand, arrow, onOpenDashboards }: {
  state: Workspace; allItems: LocatedDashboard[]; apply: ApplyAction; onOpenDashboards: (ids: string[]) => void;
  panel: RefObject<HTMLDivElement | null>; brand: RefObject<HTMLButtonElement | null>; arrow: RefObject<SVGSVGElement | null>;
}) {
  const [search, setSearch] = useState('');
  const [editingFolders, setEditingFolders] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const folderPlus = useRef<HTMLButtonElement>(null);
  const folder = activeFolder(state);
  const deletingFolder = editor?.kind === 'folder-delete' ? state.folders.find(item => item.id === editor.id) : undefined;
  const renamingFolder = editor?.kind === 'folder-name' ? state.folders.find(item => item.id === editor.id) : undefined;
  const query = search.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(query);
  const folders = state.folders.filter(item => matches(item.name));
  const dashboards = allItems.filter(item => query
    ? matches(item.name) || (item.folderName !== undefined && matches(item.folderName))
    : !folder || item.folderId === folder.id);

  useEffect(() => { input.current?.focus(); }, []);
  useLayoutEffect(() => {
    function reposition() {
      const dropdown = panel.current;
      if (!dropdown || !brand.current || !arrow.current) return;
      const scale = dropdown.offsetWidth ? dropdown.getBoundingClientRect().width / dropdown.offsetWidth : 1;
      const left = Math.max(8, Math.min(arrow.current.getBoundingClientRect().left - 4, innerWidth - dropdown.getBoundingClientRect().width - 8));
      dropdown.style.left = left / scale + 'px';
      const header = brand.current.closest('.site-header') ?? brand.current;
      dropdown.style.top = (header.getBoundingClientRect().bottom + 1) / scale + 'px';
    }
    reposition();
    window.addEventListener('resize', reposition);
    return () => window.removeEventListener('resize', reposition);
  }, [panel, brand, arrow]);

  function selectFolder(id: string | null) {
    setSearch('');
    setEditor(null);
    void apply({ type: 'select-folder', id });
  }

  function toggleFolderMode() {
    setEditingFolders(!editingFolders);
    setEditor(editingFolders ? null : { kind: 'folder-name' });
    if (!editingFolders) setSearch('');
  }

  function closeFolderEditor(saved: boolean) {
    setEditor(null);
    if (saved) setSearch('');
    folderPlus.current?.focus();
  }

  return <div ref={panel} className="workspace-dropdown" id="workspace-dropdown" role="dialog" aria-label="Pages and dashboards">
    <SearchField id="workspace-search" inputRef={input} placeholder="Search" value={search} onChange={value => {
      setSearch(value);
      setEditor(null);
    }} />
    <div className="dropdown-content">
      <section aria-labelledby="folders-heading">
        <div className="section-heading">
          <h2 id="folders-heading">Folders</h2>
          <button ref={folderPlus} type="button" className="section-plus" aria-label="Edit folders"
            title={editingFolders ? 'Exit folder editing' : 'Edit or create folders'} aria-pressed={editingFolders} onClick={toggleFolderMode}>＋</button>
        </div>
        {folders.length > 0 && <div className="folder-list">
          {folders.map((item, index) => {
            const editable = editingFolders && !isFixedFolder(item);
            return <span className="folder-choice" key={item.id}>
              <button type="button" className={`folder-link${folder?.id === item.id ? ' is-selected' : ''}`} aria-pressed={editable ? undefined : folder?.id === item.id}
                title={editable ? `Rename folder ${item.name}` : item.name} onClick={() => {
                  if (editable) setEditor({ kind: 'folder-name', id: item.id });
                  else selectFolder(item.id);
                }}>{item.name}</button>
              {editable && <button type="button" className="folder-remove" aria-label={`Delete folder ${item.name}`} title={`Delete folder ${item.name}`}
                aria-expanded={deletingFolder?.id === item.id}
                onClick={event => setEditor({ kind: 'folder-delete', id: item.id, anchor: event.currentTarget })}>×</button>}
              {index < folders.length - 1 && <span className="folder-dot" aria-hidden="true">•</span>}
            </span>;
          })}
        </div>}
        {editor?.kind === 'folder-name' && (renamingFolder || editor.id === undefined) && <NameForm key={renamingFolder ? `rename:${renamingFolder.id}` : 'create'}
          noun="folder" item={renamingFolder} items={state.folders} onClose={closeFolderEditor}
          onSave={name => apply(renamingFolder ? { type: 'rename-folder', name, id: renamingFolder.id } : { type: 'create-folder', name, id: crypto.randomUUID() })} />}
        {editor?.kind === 'folder-delete' && deletingFolder && <DeleteForm key={deletingFolder.id} label={`Confirm deletion of ${deletingFolder.name}`} confirmLabel="Delete folder" onCancel={() => {
          editor.anchor.focus();
          setEditor(null);
        }} onConfirm={async () => {
          await apply({ type: 'delete-folder', id: deletingFolder.id });
          closeFolderEditor(true);
        }}>
          <p>Delete folder “{deletingFolder.name}”?</p>
          {deletingFolder.dashboards.length > 0 && <p>The dashboards will move out of this folder.</p>}
          {deletingFolder.dashboards.some(item => hasName(state.looseDashboards, item.name)) && <p>Duplicate names will receive a number.</p>}
        </DeleteForm>}
      </section>
      <DashboardSection state={state} folder={folder} dashboards={dashboards} searching={!!query} creating={editor?.kind === 'dashboard'} apply={apply} onOpenDashboards={onOpenDashboards}
        onToggleCreate={() => setEditor(editor?.kind === 'dashboard' ? null : { kind: 'dashboard' })}
        onFinishCreate={saved => { setEditor(null); if (saved) setSearch(''); }} onLeaveFolder={() => selectFolder(null)} />
    </div>
  </div>;
}
