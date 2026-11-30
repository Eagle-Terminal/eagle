import { useId } from 'react';
import type { ReactNode, Ref } from 'react';

export function SearchField({ id, inputRef, label, placeholder, value, onChange, onFocus, children }: {
  id?: string;
  inputRef?: Ref<HTMLInputElement>;
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  children?: ReactNode;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return <div className="search-row">
    {!placeholder && <label htmlFor={inputId}>Search</label>}
    <input ref={inputRef} id={inputId} aria-label={label ?? placeholder} placeholder={placeholder} type="search" autoComplete="off" value={value}
      onFocus={onFocus} onClick={onFocus} onChange={event => onChange(event.target.value)} />
    {children}
  </div>;
}

export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase();
}
