import { useEffect, useImperativeHandle, useInsertionEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { problemColumns, type Problem } from './diagnostics.ts';
import type { mountSource, SourceDocument } from './sourceMonaco.ts';
import './source-editor.css';

export type SourceActions = { find(): void; goToProblem(problem?: Problem): void };

export type SourceProps = {
  ref?: Ref<SourceActions>;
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
  minimap?: boolean;
  problems: readonly Problem[];
};

export function SourceEditor(props: SourceProps) {
  const host = useRef<HTMLDivElement>(null);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<ReturnType<typeof mountSource> | null>(null);
  const [documents] = useState(() => new Map<string, SourceDocument>());
  const latest = useRef(props);
  const [ready, setReady] = useState(false);
  const [plainFind, setPlainFind] = useState<string>();
  const search = useRef<HTMLInputElement>(null);

  // Activity disconnects layout/passive effects while access is being rechecked.
  // The insertion cleanup runs only when React removes this workspace, including
  // sign-out while hidden. Keep undo stacks local to this component's lifetime.
  useInsertionEffect(() => () => {
    editor.current?.dispose();
    editor.current = null;
    for (const doc of documents.values()) doc.model.dispose();
    documents.clear();
  }, [documents]);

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
      editor.current = mountSource(host.current, latest.current, documents);
      const input = fallback.current;
      if (input && input === document.activeElement) {
        editor.current.restoreSelection(input.selectionStart, input.selectionEnd);
      }
      const finding = search.current === document.activeElement;
      setReady(true);
      setPlainFind(undefined);
      if (finding) editor.current.find();
    }).catch(error => {
      if (active) {
        setReady(false);
        console.warn('Using the plain text editor.', error);
      }
    });
    return () => {
      active = false;
      editor.current?.dispose();
      editor.current = null;
    };
  }, [documents]);

  useEffect(() => setPlainFind(undefined), [props.documentId]);

  function find() {
    if (editor.current) return editor.current.find();
    const input = fallback.current;
    if (!input) return;
    if (plainFind !== undefined) {
      setPlainFind(undefined);
      input.focus();
      return;
    }
    setPlainFind(input.value.slice(input.selectionStart, input.selectionEnd).split('\n')[0]);
  }
  function goToProblem(problem = props.problems.find(p => p.line)) {
    if (!problem?.line) return;
    if (editor.current) return editor.current.goToProblem(problem);
    const input = fallback.current;
    if (!input) return;
    const rows = input.value.split('\n');
    const index = problem.line - 1;
    if (index < 0 || index >= rows.length) return;
    const offset = rows.slice(0, index).reduce((sum, row) => sum + row.length + 1, 0);
    const range = problemColumns(rows[index], problem.column, problem.endColumn);
    setPlainFind(undefined);
    input.focus();
    input.setSelectionRange(offset + range.startColumn - 1, offset + range.endColumn - 1);
  }
  useImperativeHandle(props.ref, () => ({ find, goToProblem }));

  // Retain a basic literal search when the Monaco chunk cannot load.
  function findPlain(backward: boolean) {
    const input = fallback.current;
    if (!input || !plainFind) return;
    const value = input.value.toLowerCase(), query = plainFind.toLowerCase();
    const match = backward ? input.selectionStart > 0 ? value.lastIndexOf(query, input.selectionStart - 1) : -1
      : value.indexOf(query, input.selectionEnd);
    const index = match >= 0 ? match : backward ? value.lastIndexOf(query) : value.indexOf(query);
    if (index >= 0) {
      input.focus();
      input.setSelectionRange(index, index + query.length);
      search.current?.focus();
    }
  }

  return <div className="source-editor" onKeyDownCapture={event => {
    if (!editor.current && event.key === 'F8') {
      event.preventDefault();
      const input = fallback.current;
      const rows = input?.value.slice(0, input.selectionStart).split('\n') ?? [];
      const column = (rows.at(-1)?.length ?? 0) + 1;
      const marked = props.problems.filter(p => p.line).sort((a, b) =>
        a.line! - b.line! || (a.column ?? 1) - (b.column ?? 1));
      if (event.shiftKey) marked.reverse();
      goToProblem(marked.find(p => {
        const delta = p.line! - rows.length || (p.column ?? 1) - column;
        return event.shiftKey ? delta < 0 : delta > 0;
      }) ?? marked[0]);
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && (event.target as HTMLElement).closest('.find-widget, .eb-plain-find')) return;
    const action = event.key.toLowerCase() === 'f' && !editor.current ? () => search.current ? search.current.select() : find()
      : event.key === 'Enter' ? () => props.onRun(editor.current?.value() ?? fallback.current?.value ?? props.value)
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
    {!ready && plainFind !== undefined && <div className="eb-plain-find" role="search">
      <input ref={search} aria-label="Find in code" placeholder="Find" value={plainFind} autoFocus
        onChange={event => setPlainFind(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); findPlain(event.shiftKey); }
          if (event.key === 'Escape') { event.stopPropagation(); setPlainFind(undefined); fallback.current?.focus(); }
        }}/>
      <button aria-label="Previous match" onClick={() => findPlain(true)}>↑</button>
      <button aria-label="Next match" onClick={() => findPlain(false)}>↓</button>
      <button aria-label="Close find" onClick={() => { setPlainFind(undefined); fallback.current?.focus(); }}>×</button>
    </div>}
  </div>;
}
