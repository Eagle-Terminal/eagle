import { useId } from 'react';
import type { ReactNode, Ref } from 'react';

export function SearchField({ id, inputRef, label, value, onChange, children }: {
  id?: string;
  inputRef?: Ref<HTMLInputElement>;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return <div className="search-row">
    <label htmlFor={inputId}>Search</label>
    <input ref={inputRef} id={inputId} aria-label={label} type="search" autoComplete="off" value={value}
      onChange={event => onChange(event.target.value)} />
    {children}
  </div>;
}

export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase();
}
