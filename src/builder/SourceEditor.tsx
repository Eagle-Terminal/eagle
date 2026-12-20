import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { mountSource } from './sourceMonaco.ts';
import './source-editor.css';

export type SourceProps = {
  documentId?: string;
  openFiles?: readonly { id: string }[];
  value: string;
  kind: 'Panel' | 'Indicator' | 'Metric';
  onChange: (source: string) => void;
  onRun: (value: string) => void;
  onSave: () => void;
  onCursor: (line: number, column: number) => void;
  fontSize: number;
  wrap: boolean;
  problem?: { line: number; column: number; message: string };
  jump?: { line: number; column: number; id: number };
};

export function SourceEditor(props: SourceProps) {
  const host = useRef<HTMLDivElement>(null);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<ReturnType<typeof mountSource> | null>(null);
  const latest = useRef(props);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    latest.current = props;
    editor.current?.sync(props);
  });

  useLayoutEffect(() => {
    if (!latest.current.value) fallback.current?.focus({ preventScroll: true });
  }, [props.documentId]);

  useEffect(() => {
    // The text area stays editable while the editor is downloading or if the chunk is unavailable.
    if (!window.ResizeObserver || !window.matchMedia) return;
    let active = true;
    void import('./sourceMonaco.ts').then(({ mountSource }) => {
      if (!active || !host.current) return;
      editor.current = mountSource(host.current, latest.current);
      const input = fallback.current;
      if (input && input === document.activeElement) {
        editor.current.restoreSelection(input.selectionStart, input.selectionEnd);
      }
      setReady(true);
    }).catch(error => {
      if (active) console.warn('Using the plain text editor.', error);
    });
    return () => {
      active = false;
      editor.current?.dispose();
      editor.current = null;
    };
  }, []);

  useEffect(() => {
    const input = fallback.current;
    const jump = props.jump;
    if (!jump || !input || editor.current) return;
    const rows = input.value.split('\n');
    const line = Math.max(0, Math.min(jump.line - 1, rows.length - 1));
    const offset = rows.slice(0, line).reduce((sum, row) => sum + row.length + 1, 0)
      + Math.max(0, Math.min(jump.column - 1, rows[line].length));
    input.focus();
    input.setSelectionRange(offset, offset);
  }, [props.jump]);

  return <div className="source-editor" onKeyDownCapture={event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const action = event.key === 'Enter' ? () => props.onRun(editor.current?.value() ?? fallback.current?.value ?? props.value)
      : event.key.toLowerCase() === 's' ? props.onSave : null;
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) action();
    }
  }}>
    <div className="source-editor-host" ref={host} />
    {!ready && <textarea key={props.documentId} ref={fallback} aria-label="Source code" placeholder="Type or paste code here" spellCheck={false}
      style={{ fontSize: props.fontSize, lineHeight: `${props.fontSize + 8}px` }}
      wrap={props.wrap ? 'soft' : 'off'} value={props.value}
      onChange={event => props.onChange(event.currentTarget.value)}
      onSelect={event => {
        const input = event.currentTarget;
        const before = input.value.slice(0, input.selectionStart);
        props.onCursor(before.split('\n').length, before.length - before.lastIndexOf('\n'));
      }} />}
  </div>;
}
