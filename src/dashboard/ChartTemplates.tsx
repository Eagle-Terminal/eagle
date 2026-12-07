import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { MAX_CHART_TEMPLATES } from './chartTemplates.ts';
import type { ChartSettings } from './chartTemplates.ts';

export function ChartTemplates<View>({ label, settings, fallback, onSettings }: {
  label: string;
  settings?: ChartSettings<View>;
  fallback: View;
  onSettings: (settings: ChartSettings<View>) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [name, setName] = useState<string>();
  const templates = settings?.templates ?? [];
  const close = () => { setAnchor(undefined); setName(undefined); };
  const draft = name?.trim() ?? '';
  const canSave = !!draft && templates.length < MAX_CHART_TEMPLATES &&
    !templates.some(template => template.name.toLowerCase() === draft.toLowerCase());
  return <>
    <button type="button" className="market-compact-button chart-templates" aria-label={label + ' templates'}
      aria-haspopup="dialog" aria-expanded={!!anchor} title={settings?.active ?? 'Default'}
      onClick={event => anchor ? close() : setAnchor(event.currentTarget)}>
      {settings?.active ?? 'Default'} <span aria-hidden="true">▾</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} alignEnd dialog label={label + ' Templates'} onClose={close}>
      <button type="button" onClick={() => { onSettings({ view: fallback, templates }); close(); }}>Default</button>
      <div className="section-heading">My Templates</div>
      {templates.map(template => <div className="chart-template-row" key={template.name}>
        <button type="button" aria-pressed={settings?.active === template.name}
          title={template.name} onClick={() => { onSettings({ view: template.view, templates, active: template.name }); close(); }}>
          <span>{template.name}</span>
        </button>
        <button type="button" aria-label={'Delete template ' + template.name} onClick={() => onSettings({
          view: settings?.view ?? fallback,
          active: settings?.active === template.name ? undefined : settings?.active,
          templates: templates.filter(item => item !== template),
        })}>×</button>
      </div>)}
      {name === undefined ? <button type="button" disabled={templates.length >= MAX_CHART_TEMPLATES}
        onClick={() => setName('')}>Save New Template</button> : <form className="market-popup-editor" onSubmit={event => {
          event.preventDefault();
          if (!canSave) return;
          const view = settings?.view ?? fallback;
          onSettings({ view, templates: [...templates, { name: draft, view }], active: draft });
          close();
        }}>
        <input aria-label="Template name" placeholder="Template name" maxLength={60} value={name}
          onChange={event => setName(event.currentTarget.value)} />
        <button type="submit" disabled={!canSave}>Save</button>
      </form>}
    </ActionMenu>}
  </>;
}
