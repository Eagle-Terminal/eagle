import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { PinIcon } from '../dashboard/MarketFlags.tsx';
import { DRAWING_ICONS } from './chartIcons.tsx';
import { TOOLS, TOOL_IDS, toolDefaults } from './engine/index.ts';
import type { DrawingSpec, ToolId } from './engine/index.ts';
import type { ChartLibrary } from './chartSettings.ts';
import type { DrawingBook, DrawingDefaults, DrawingTemplate } from './drawingStorage.ts';

export type DrawingSource = { chartId: string; dashboardId: string; folderId: string | null; label: string; book: DrawingBook };
export type DrawingTreeActions = {
  sources: readonly DrawingSource[];
  selected?: DrawingSpec;
  open: (source: DrawingSource, key: string, id: string) => void;
  manage: () => void;
  save: (tool: ToolId, value: DrawingTemplate, previous?: string) => void;
  apply: (tool: ToolId, value: DrawingTemplate) => void;
  remove: (tool: ToolId, name: string) => void;
};

const templateKey = (tool: ToolId, name: string) => 'drawingTemplate:' + tool + ':' + name;
const tickerLabel = (key: string) => key.startsWith('symbol:') ? key.slice(7) : 'No symbol';
type Draft = { tool: ToolId; name: string; source?: DrawingDefaults; previous?: string };

export function DrawingTree({ query, library, actions, favorite, toggle }: {
  query: string; library: ChartLibrary; actions: DrawingTreeActions;
  favorite: (key: string) => boolean; toggle: (key: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [menu, setMenu] = useState<{ anchor: HTMLButtonElement; tool: ToolId; template: DrawingTemplate }>();
  const [error, setError] = useState('');
  const term = query.trim().toLowerCase();
  const matches = (label: string) => term.split(/\s+/).every(word => label.toLowerCase().includes(word));
  const drawings = new Map<string, { source: DrawingSource; spec: DrawingSpec }[]>();
  for (const source of actions.sources) for (const [key, specs] of Object.entries(source.book)) {
    const found = specs.filter(spec => matches([tickerLabel(key), source.label, TOOLS[spec.type].name, spec.text].join(' ')));
    if (!found.length) continue;
    const entries = drawings.get(key) ?? [];
    for (const spec of found) if (!entries.some(entry => entry.spec.id === spec.id)) entries.push({ source, spec });
    drawings.set(key, entries);
  }
  const templates = TOOL_IDS.flatMap(tool => (library.drawingTemplates?.[tool] ?? [])
    .filter(template => matches(template.name + ' ' + TOOLS[tool].name)).map(template => ({ tool, template })));
  const create = (drawing?: DrawingSpec) => {
    setError('');
    setDraft({ tool: drawing?.type ?? 'trendline', name: '', source: drawing });
  };

  return <section aria-label="Drawings tree" className="chart-drawing-tree">
    <h3>Drawing templates</h3>
    <button type="button" className="chart-template-new" onClick={() => create(actions.selected)}>New template</button>
    {draft && <form className="chart-template-create" onSubmit={event => {
      event.preventDefault();
      const name = draft.name.trim();
      if (!name) return;
      if (library.drawingTemplates?.[draft.tool]?.some(item => item.name !== draft.previous && item.name.toLowerCase() === name.toLowerCase())) {
        setError('A template with this name already exists for this tool.');
        return;
      }
      const { style, options } = draft.source ?? library.drawingDefaults?.[draft.tool] ?? toolDefaults(draft.tool);
      actions.save(draft.tool, { name, style, options }, draft.previous);
      setDraft(undefined);
    }}>
      <label className="chart-field">Name<input aria-label="Drawing template name" value={draft.name} maxLength={70} required
        onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label className="chart-field">Drawing tool<select value={draft.tool} disabled={!!draft.source}
        onChange={event => setDraft({ ...draft, tool: event.target.value as ToolId })}>
        {TOOL_IDS.map(id => <option key={id} value={id}>{TOOLS[id].name}</option>)}
      </select></label>
      {error && <span role="alert">{error}</span>}
      <div className="chart-drawing-actions">
        <button type="submit">{draft.previous ? 'Save changes' : 'Create template'}</button>
        <button type="button" onClick={() => setDraft(undefined)}>Cancel</button>
      </div>
    </form>}
    {!templates.length && <p className="chart-menu-empty">No matching templates.</p>}
    {templates.map(({ tool, template }) => {
      const key = templateKey(tool, template.name);
      const pinned = favorite(key);
      const expanded = menu?.tool === tool && menu.template.name === template.name;
      return <div key={key} className="chart-menu-item">
        <button type="button" data-chart-choice onClick={() => actions.apply(tool, template)}>
          <span className="chart-menu-icon" aria-hidden="true">{DRAWING_ICONS[tool]}</span>{template.name}
        </button>
        <button type="button" className="pin-button chart-menu-pin" aria-pressed={pinned}
          aria-label={(pinned ? 'Unpin ' : 'Pin ') + template.name} onClick={() => toggle(key)}><PinIcon /></button>
        <MoreActionsButton label={'Options for ' + template.name} expanded={expanded}
          onClick={event => setMenu(expanded ? undefined : { anchor: event.currentTarget, tool, template })} />
      </div>;
    })}
    {menu && <ActionMenu anchor={menu.anchor} alignEnd label="Drawing template options" onClose={() => setMenu(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setError('');
        setDraft({ tool: menu.tool, name: menu.template.name, source: menu.template, previous: menu.template.name });
        setMenu(undefined);
      }}>Edit name</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={actions.selected?.type !== menu.tool} onClick={() => {
        if (actions.selected?.type === menu.tool) {
          const { style, options } = actions.selected;
          actions.save(menu.tool, { ...menu.template, style, options }, menu.template.name);
        }
        setMenu(undefined);
      }}>Overwrite with selected drawing</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
        actions.remove(menu.tool, menu.template.name);
        setMenu(undefined);
      }}>Delete</button>
    </ActionMenu>}
    <h3>Drawings by symbol</h3>
    <button type="button" onClick={actions.manage}>Manage drawings on this chart</button>
    {!drawings.size && <p className="chart-menu-empty">No matching drawings.</p>}
    {[...drawings].sort(([a], [b]) => tickerLabel(a).localeCompare(tickerLabel(b))).map(([key, entries]) =>
      <details key={key} open={term ? true : undefined}>
        <summary>{tickerLabel(key)} <small>{entries.length}</small></summary>
        {entries.map(({ source, spec }) => <div key={spec.id} className="chart-tree-drawing">
          <button type="button" data-chart-choice title={source.label} onClick={() => actions.open(source, key, spec.id)}>
            <span className="chart-menu-icon" aria-hidden="true">{DRAWING_ICONS[spec.type]}</span>
            <span>{spec.text.trim() || TOOLS[spec.type].name}<small>{source.label}</small></span>
          </button>
          <button type="button" title="Use as template" aria-label="Use drawing as template" onClick={() => create(spec)}>+</button>
        </div>)}
      </details>)}
  </section>;
}
