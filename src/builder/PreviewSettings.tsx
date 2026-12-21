import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ActionMenu } from '../ActionMenu.tsx';
import '../chart/chart.css';
import './preview-settings.css';

type Section = {
  name: string;
  fields: { id: string | number; label: string; control: ReactNode }[];
};

export function PreviewSettings({ anchor, sections, close, children }: {
  anchor: HTMLButtonElement;
  sections: Section[];
  close: () => void;
  children?: ReactNode;
}) {
  const [selected, select] = useState('');
  const [query, search] = useState('');
  const tab = sections.find(s => s.name === selected) ?? sections[0];
  const filter = query.trim().toLowerCase();
  const visible = filter ? sections.map(section => ({
    ...section,
    fields: section.fields.filter(field => (section.name + ' ' + field.label).toLowerCase().includes(filter)),
  })).filter(section => section.fields.length) : [tab];

  // SDK panels render inside a shadow root. Use the same document and menu styles as the panel header.
  return createPortal(<ActionMenu anchor={anchor} label="Chart settings" dialog alignEnd dismissOnAnchor
    onClose={close} maxHeight={460} pinnedHeader={<div className="chart-menu-head eb-preview-settings-head">
      <div className="chart-settings-search">
        <input type="search" aria-label="Search chart settings" placeholder="Search"
          value={query} onChange={event => search(event.target.value)} />
      </div>
      <nav className="chart-menu-tabs" aria-label="Chart settings tabs">
        {sections.map(section => <button key={section.name} type="button" aria-pressed={tab === section && !filter}
          onClick={() => { select(section.name); search(''); }}>{section.name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body eb-preview-settings">
      {visible.map(section => <section key={section.name}>
        {sections.length > 1 && <h3>{section.name}</h3>}
        {section.fields.map(field => <div key={field.id} className="chart-field">
          <span>{field.label}</span>
          <div className="chart-field-value">{field.control}</div>
        </div>)}
      </section>)}
      {!visible.length && <p className="chart-menu-empty">No results found</p>}
      {children}
    </div>
  </ActionMenu>, anchor.ownerDocument.body);
}
