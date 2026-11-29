import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { hasName, MAX_NAME_LENGTH } from './workspace.ts';

export function NameForm({ noun, items, item, onSave, onClose }: {
  noun: 'folder' | 'dashboard';
  items: { id: string; name: string }[];
  item?: { id: string; name: string };
  onSave: (name: string) => Promise<boolean>;
  onClose: (saved: boolean) => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const itemId = item?.id;
  const dashboardEdit = noun === 'dashboard' && item !== undefined;
  const label = dashboardEdit ? `Edit ${item?.name}` : `${item ? 'Rename' : 'Create'} ${noun}`;

  useEffect(() => {
    input.current?.focus();
    if (itemId !== undefined) input.current?.select();
  }, [itemId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (saving) return;
    if (!value) {
      setError('Enter a name.');
      input.current?.focus();
      return;
    }
    if (hasName(items, value, itemId)) {
      setError(`A ${noun} with this name already exists.`);
      return;
    }
    setSaving(true);
    const saved = await onSave(value);
    setSaving(false);
    if (!saved) {
      setError('The list changed before saving. Check the name and try again.');
      return;
    }
    if (input.current?.isConnected) onClose(true);
  }

  return <form className="create-form" aria-label={label} onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(false); }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label={`Name of ${noun}`} placeholder={dashboardEdit ? undefined : `Name of ${noun}`}
        maxLength={MAX_NAME_LENGTH} value={name} onChange={event => { setName(event.target.value); setError(''); }}
        aria-invalid={!!error} aria-describedby={error ? errorId : undefined} />
      <button type="submit" className="create-submit" disabled={saving}>{item ? 'Save' : 'Create'}</button>
      {dashboardEdit
        ? <button type="button" className="create-submit" onClick={() => onClose(false)}>Cancel</button>
        : <button type="button" className="close-button" aria-label={item ? 'Cancel rename' : 'Cancel creation'} title="Cancel" onClick={() => onClose(false)}>×</button>}
    </div>
    {error && <p className="form-error" id={errorId} role="alert">{error}</p>}
  </form>;
}

export function DeleteForm({ label, confirmLabel, onConfirm, onCancel, children }: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);

  return <form className="create-form action-form" aria-label={label} onSubmit={event => {
    event.preventDefault();
    onConfirm();
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }}>
    {children}
    <div className="create-fields">
      <button type="submit" className="create-submit confirm-delete">{confirmLabel}</button>
      <button ref={cancel} type="button" className="create-submit" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
