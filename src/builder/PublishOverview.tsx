import { useId, useLayoutEffect, useRef } from 'react';
import { WatchActionIcon } from '../dashboard/WatchActionIcon.tsx';
import { Icon } from './BuilderToolbar.tsx';
import { PublishLegend } from './PublishLegend.tsx';
import type { PublishDraft } from './publishDraft.ts';
import type { Project } from './scripts.ts';

function TextField({ label, value, placeholder, onChange, required = false, maxLength }: {
  label: string; value: string; placeholder: string; onChange: (value: string) => void; required?: boolean;
  maxLength?: number;
}) {
  const id = useId();
  return <div>
    <div className="eb-pub-heading">
      <label htmlFor={id}>{label}</label>{!required && <small>Optional</small>}
    </div>
    <textarea id={id} aria-label={required ? 'Description' : label} rows={2} placeholder={placeholder}
      value={value} required={required} maxLength={maxLength} onChange={event => onChange(event.target.value)}/>
  </div>;
}

export function PublishOverview({ draft, type, change, note = '', changeNote }: {
  draft: PublishDraft; type: Project['type']; change: (patch: Partial<PublishDraft>) => void;
  note?: string; changeNote?: (note: string) => void;
}) {
  const lastTitle = useRef<HTMLInputElement>(null);
  const added = useRef(false);
  const { sections } = draft;
  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    lastTitle.current?.focus();
  }, [sections.length]);

  function updateSection(id: string, patch: { title?: string; body?: string }) {
    change({ sections: sections.map(item => item.id === id ? { ...item, ...patch } : item) });
  }

  return <div className="eb-pub-overview">
    <TextField label={'About this ' + type.toLowerCase()} value={draft.description} required
      placeholder="What does it do and how do you use it?" onChange={description => change({ description })}/>
    {changeNote && <TextField label="Release notes" value={note} maxLength={500}
      placeholder="What changed in this version?" onChange={changeNote}/>}
    <TextField label="How to use" value={draft.instructions}
      placeholder="Explain how to get started…" onChange={instructions => change({ instructions })}/>
    <PublishLegend title={draft.legendTitle} onTitle={legendTitle => change({ legendTitle })}
      items={draft.legend} onChange={legend => change({ legend })}/>
    <TextField label="Additional information" value={draft.notes}
      placeholder="Add notes, limitations or data sources…" onChange={notes => change({ notes })}/>
    {sections.map(({ id, title, body }, i) => <div key={id} className="eb-pub-section">
      <div>
        <input ref={i === sections.length - 1 ? lastTitle : undefined} type="text"
          aria-label={'Section title ' + (i + 1)} placeholder="Section title" value={title}
          onChange={event => updateSection(id, { title: event.target.value })}/>
        <button type="button" aria-label={'Remove section ' + (i + 1)} title="Remove section"
          onClick={() => change({ sections: sections.filter(section => section.id !== id) })}>
          <WatchActionIcon kind="delete"/>
        </button>
      </div>
      <textarea aria-label={'Section text ' + (i + 1)} placeholder="Write the section text…" rows={2}
        value={body} onChange={event => updateSection(id, { body: event.target.value })}/>
    </div>)}
    <button className="eb-add-section" type="button" onClick={() => {
      added.current = true;
      change({ sections: [...sections, { id: crypto.randomUUID(), title: '', body: '' }] });
    }}><Icon name="new" size={14}/>Add section</button>
  </div>;
}
