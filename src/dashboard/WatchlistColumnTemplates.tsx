import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { DEFAULT_WATCH_COLUMNS, MAX_COLUMN_TEMPLATES } from './marketData.ts';
import type { ColumnTemplate, MarketData, UpdateMarket } from './marketData.ts';

function canSaveTemplate(name: string, templates: ColumnTemplate[]) {
  const key = name.trim().toLowerCase();
  return Boolean(key) && templates.length < MAX_COLUMN_TEMPLATES && !templates.some(template => template.name.toLowerCase() === key);
}

export function WatchlistColumnTemplates({ data, listId, templates, showAdd, onApply, update }: {
  data: MarketData; listId: string; templates: ColumnTemplate[]; showAdd: boolean;
  onApply: (template: ColumnTemplate) => void; update: UpdateMarket;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<{ name: string; anchor: HTMLButtonElement; confirm?: true }>();

  async function saveTemplate() {
    const templateName = name.trim();
    const saved = await update(current => {
      const source = current.lists.find(item => item.id === listId);
      const savedTemplates = current.columnTemplates ?? [];
      if (!source || !canSaveTemplate(templateName, savedTemplates)) return current;
      const columns = (source.columns ?? DEFAULT_WATCH_COLUMNS).map(({ booleanValues, ...column }) => column);
      return { ...current, columnTemplates: [...savedTemplates, { name: templateName, columns }] };
    });
    if (saved) {
      setName('');
      setCreating(false);
    }
  }

  const favorites = templates.filter(template => template.favorite);
  return <>
    {!!favorites.length && <div className="folder-list market-template-favorites" aria-label="Favorite Watchlist templates">
      {favorites.map(template => <button key={template.name} type="button" className="folder-link"
        onClick={() => onApply(template)}>{template.name}</button>)}
    </div>}
    {showAdd && (creating ? <form className="market-template-form" onSubmit={event => { event.preventDefault(); void saveTemplate(); }}>
      <input autoFocus aria-label="Template name" placeholder="Template name" maxLength={80} value={name}
        onChange={event => setName(event.target.value)} />
      <button type="submit" disabled={!canSaveTemplate(name, data.columnTemplates ?? [])}>Save</button>
    </form> : <button type="button" role="menuitem" tabIndex={-1} disabled={(data.columnTemplates?.length ?? 0) >= MAX_COLUMN_TEMPLATES}
      onClick={() => setCreating(true)}>Add template</button>)}
    {templates.map(template => <div className="market-template-row" key={template.name}>
      <button type="button" role="menuitem" tabIndex={-1} className="market-template-name" title={template.name}
        onClick={() => onApply(template)}>{template.name}</button>
      <MoreActionsButton label={'Options for ' + template.name} expanded={menu?.name === template.name} onClick={event =>
        setMenu(menu?.name === template.name ? undefined : { name: template.name, anchor: event.currentTarget })} />
    </div>)}
    {menu && templates.some(template => template.name === menu.name) && <ActionMenu anchor={menu.anchor} alignEnd dialog={menu.confirm}
      label={menu.confirm ? 'Delete Watchlist template' : 'Watchlist template options'} onClose={() => setMenu(undefined)}>
      {menu.confirm ? <DeleteForm label={'Confirm deletion of ' + menu.name} confirmLabel="Delete"
        onCancel={() => { setMenu(undefined); menu.anchor.focus({ preventScroll: true }); }} onConfirm={() => {
          void update(current => ({ ...current, columnTemplates: current.columnTemplates?.filter(template => template.name !== menu.name) }));
          setMenu(undefined);
        }}><p>Delete “{menu.name}”?</p></DeleteForm>
      : <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
          void update(current => ({ ...current, columnTemplates: current.columnTemplates?.map(template => template.name === menu.name
            ? { ...template, favorite: !template.favorite } : template) }));
          setMenu(undefined);
        }}>{favorites.some(template => template.name === menu.name) ? 'Remove from Favorites' : 'Add to Favorites'}</button>
        <button type="button" role="menuitem" tabIndex={-1} className="menu-delete"
          onClick={() => setMenu({ ...menu, confirm: true })}>Delete template</button>
      </>}
    </ActionMenu>}
  </>;
}
