import { useState } from 'react';
import { ActionMenu } from './ActionMenu.tsx';

export function useMultiSelect() {
  const [ids, setIds] = useState<Set<string>>();
  return {
    active: ids !== undefined,
    ids: ids ?? new Set<string>(),
    start: (id?: string) => setIds(new Set(id ? [id] : [])),
    toggle: (id: string) => setIds(current => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    }),
    exit: () => setIds(undefined),
  };
}

export function SelectItem({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return <input className="multi-select-item" type="checkbox" aria-label={'Select ' + label} checked={checked} onChange={onChange} />;
}

export type BulkDestination = { id: string | null; label: string };
export type BulkAction = { label: string; run: (destination?: string | null) => void; destinations?: BulkDestination[]; confirm?: boolean };
export function BulkActions({ count, actions, onExit, share }: {
  count: number; actions: BulkAction[]; onExit: () => void; share?: string;
}) {
  const [dialog, setDialog] = useState<{ label: string; anchor: HTMLButtonElement }>();
  const [status, setStatus] = useState('');
  const current = actions.find(action => action.label === dialog?.label);
  return <div className="multi-select-tools" role="group" aria-label="Selection actions">
    <strong>{count} selected</strong>
    {actions.map(action => <button key={action.label} type="button" disabled={!count || action.destinations?.length === 0}
      onClick={event => {
        if (action.confirm || action.destinations) setDialog({ label: action.label, anchor: event.currentTarget });
        else action.run();
      }}>{action.label}</button>)}
    {share !== undefined && <button type="button" disabled={!count} onClick={event => {
      setStatus('');
      setDialog({ label: 'Share', anchor: event.currentTarget });
    }}>Share</button>}
    <button type="button" onClick={onExit}>Done</button>
    {dialog && <ActionMenu anchor={dialog.anchor} label={dialog.label + ' selected'} dialog={!current?.destinations} onClose={() => setDialog(undefined)}>
      {current?.destinations?.map(destination => <button key={destination.id ?? ''} type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setDialog(undefined); current.run(destination.id); }}>{destination.label}</button>)}
      {current?.confirm && <button type="button" onClick={() => { setDialog(undefined); current.run(); }}>Confirm {current.label.toLowerCase()}</button>}
      {dialog.label === 'Share' && <div className="multi-select-share">
        <textarea readOnly aria-label="Share selection" value={share} onFocus={event => event.currentTarget.select()} />
        <button type="button" onClick={async () => {
          try {
            const clipboard = dialog.anchor.ownerDocument.defaultView?.navigator.clipboard;
            if (!clipboard) throw Error();
            await clipboard.writeText(share ?? '');
            setStatus('Copied');
          }
          catch { setStatus('Select and copy the text.'); }
        }}>Copy text</button>
        {status && <span role="status">{status}</span>}
      </div>}
    </ActionMenu>}
  </div>;
}
