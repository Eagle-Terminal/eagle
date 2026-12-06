import { useState } from 'react';
import type { ReactNode } from 'react';
import { indicatorLabel } from './chartSettings.ts';
import type { ChartSettings, ChartTemplate, ChartTemplateOptions, Timeframe } from './chartSettings.ts';
import { TIMEFRAMES } from './timeframes.ts';

function TemplateFields({ draft, set, symbol, timeframe, nameTaken }: {
  draft: ChartTemplateOptions; set: (draft: ChartTemplateOptions) => void; symbol: string | null;
  timeframe: Timeframe; nameTaken: boolean;
}) {
  const ticker = draft.symbol ?? symbol;
  return <>
    <label className="chart-field">Name<input aria-label="Template name" maxLength={70} value={draft.name}
      onChange={event => set({ ...draft, name: event.currentTarget.value })} /></label>
    <label className="chart-field">Toolbar icon<input aria-label="Template toolbar icon" maxLength={2} placeholder="Auto"
      value={draft.icon ?? ''} onChange={event => set({ ...draft, icon: event.currentTarget.value })} /></label>
    <label className="chart-field">Include ticker{ticker && <span>{ticker}</span>}<input type="checkbox" checked={!!draft.symbol} disabled={!ticker}
      onChange={event => set({ ...draft, symbol: event.currentTarget.checked ? ticker ?? undefined : undefined })} /></label>
    <label className="chart-field">Include timeframe<input type="checkbox" checked={!!draft.timeframe}
      onChange={event => set({ ...draft, timeframe: event.currentTarget.checked ? timeframe : undefined })} /></label>
    {draft.timeframe && <label className="chart-field">Template timeframe<select value={draft.timeframe}
      onChange={event => set({ ...draft, timeframe: event.currentTarget.value as Timeframe })}>
      {TIMEFRAMES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {nameTaken && <p className="chart-menu-empty" role="status">A template already uses that name.</p>}
  </>;
}

export function templateOptions(draft: ChartTemplateOptions): ChartTemplateOptions {
  const { name, icon, symbol, timeframe } = draft;
  return { name: name.trim(), icon: icon?.trim() || undefined, symbol, timeframe };
}

export function ChartTemplates({ templates, favorites, query, symbol, settings, apply, pin, save, update, overwrite, remove }: {
  templates: ChartTemplate[]; favorites: string[]; query: string; symbol: string | null; settings: ChartSettings;
  apply: (template: ChartTemplate) => void; pin: (key: string) => ReactNode;
  save: (options: ChartTemplateOptions) => void; update: (id: string, options: ChartTemplateOptions) => void;
  overwrite: (id: string) => void; remove: (id: string) => void;
}) {
  const [newTemplate, setNewTemplate] = useState<ChartTemplateOptions>();
  const [editing, setEditing] = useState<{ id: string; draft: ChartTemplateOptions }>();
  const [confirm, setConfirm] = useState<'overwrite' | 'delete'>();
  const search = query.trim().toLowerCase();
  const shown = templates.filter(template => `${template.name} ${template.icon ?? ''} ${template.symbol ?? ''} ${template.timeframe ?? ''}`.toLowerCase().includes(search));
  const pinned = (template: ChartTemplate) => favorites.includes('template:' + template.id);
  const nameTaken = (name: string, id?: string) => templates.some(template => template.id !== id && template.name.toLowerCase() === name.trim().toLowerCase());
  const isApplied = (template: ChartTemplate) => template.settings.type === settings.type &&
    (!template.timeframe || template.timeframe === settings.timeframe) && (!template.symbol || template.symbol === symbol) &&
    JSON.stringify(template.settings.indicators) === JSON.stringify(settings.indicators) &&
    JSON.stringify(template.settings.appearance) === JSON.stringify(settings.appearance);

  return <section aria-label="Chart templates">
    {newTemplate ? <form aria-label="New chart template" onSubmit={event => {
      event.preventDefault();
      if (!newTemplate.name.trim() || nameTaken(newTemplate.name)) return;
      save(templateOptions(newTemplate));
      setNewTemplate(undefined);
    }}>
      <TemplateFields draft={newTemplate} set={setNewTemplate} symbol={symbol} timeframe={settings.timeframe} nameTaken={nameTaken(newTemplate.name)} />
      <div className="chart-template-actions">
        <button type="submit" disabled={!newTemplate.name.trim() || nameTaken(newTemplate.name)}>Save template</button>
        <button type="button" onClick={() => setNewTemplate(undefined)}>Cancel</button>
      </div>
    </form> : <button type="button" onClick={() => setNewTemplate({ name: '' })}>Create template from current chart</button>}
    {!shown.length && <p className="chart-menu-empty">{templates.length ? 'No matching templates.' : 'No saved templates.'}</p>}
    {(['Pinned templates', 'Templates'] as const).map((group, index) => {
      const items = shown.filter(template => pinned(template) === (index === 0));
      if (!items.length) return null;
      return <section key={group} aria-label={group}>
        <h3>{group}</h3>
        {items.map(template => {
          const draft = editing?.id === template.id ? editing.draft : undefined;
          const key = 'template:' + template.id;
          return <div key={template.id}>
            <div className="chart-menu-item">
              <button type="button" data-chart-choice onClick={() => apply(template)} aria-current={isApplied(template) || undefined}>{template.name}</button>
              <button type="button" className="chart-template-details-toggle" aria-label={'Edit template ' + template.name}
                aria-expanded={!!draft} onClick={() => {
                  setEditing(draft ? undefined : { id: template.id, draft: templateOptions(template) });
                  setConfirm(undefined);
                }}>⋯</button>
              {pin(key)}
            </div>
            {draft && <div className="chart-template-detail" aria-label={'Details for ' + template.name}>
              <p className="chart-menu-empty">{template.settings.indicators.map(indicatorLabel).join(' · ') || 'No indicators'}</p>
              <TemplateFields draft={draft} set={value => setEditing({ id: template.id, draft: value })}
                symbol={symbol} timeframe={settings.timeframe} nameTaken={nameTaken(draft.name, template.id)} />
              <div className="chart-template-actions">
                <button type="button" disabled={!draft.name.trim() || nameTaken(draft.name, template.id)} onClick={() => {
                  update(template.id, templateOptions(draft)); setEditing(undefined);
                }}>Save settings</button>
                <button type="button" onClick={() => setConfirm('overwrite')}>Overwrite from chart</button>
                <button type="button" className="menu-delete" onClick={() => setConfirm('delete')}>Delete template</button>
              </div>
              {confirm && <div className="chart-template-actions" aria-label="Confirm template action" role="group">
                <button type="button" className={confirm === 'delete' ? 'menu-delete' : undefined} onClick={() => {
                  if (confirm === 'overwrite') overwrite(template.id);
                  else { remove(template.id); setEditing(undefined); }
                  setConfirm(undefined);
                }}>{confirm === 'overwrite' ? 'Confirm overwrite' : 'Confirm delete'}</button>
                <button type="button" onClick={() => setConfirm(undefined)}>Cancel</button>
              </div>}
            </div>}
          </div>;
        })}
      </section>;
    })}
  </section>;
}
