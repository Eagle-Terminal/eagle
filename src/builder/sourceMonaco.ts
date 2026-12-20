/// <reference types="vite/client" />
import { editor, MarkerSeverity, Range } from 'monaco-editor/editor';
import 'monaco-editor/features/codicon/register';
import 'monaco-editor/features/clipboard/register';
import 'monaco-editor/features/comment/register';
import 'monaco-editor/features/contextmenu/register';
import 'monaco-editor/features/bracketMatching/register';
import 'monaco-editor/features/find/register';
import 'monaco-editor/features/hover/register';
import 'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution.js';
import 'monaco-editor/features/snippet/register';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/features/wordOperations/register';
import 'monaco-editor/features/gotoError/register';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { languageIds, registerLanguage } from './sourceLanguages.ts';
import type { SourceProps } from './SourceEditor.tsx';

self.MonacoEnvironment ??= { getWorker: () => new EditorWorker() };
registerLanguage('Panel');
registerLanguage('Indicator');
registerLanguage('Metric');

function themeName(host: HTMLElement) {
  const style = getComputedStyle(host);
  const css = (token: string, fallback: string) => style.getPropertyValue('--' + token).trim() || fallback;
  const light = document.documentElement.dataset.theme === 'light';
  const base = css('surface-panel', '#080808');
  const raised = css('surface-raised', '#161616');
  const gold = css('gold', '#e0b669');
  const name = 'eagle-' + (document.documentElement.dataset.theme || 'dark');
  const type = light ? '235D9D' : '87BCEF';
  const number = light ? '7143A3' : 'CCAAF5';
  const call = light ? '96531C' : 'EFC68A';
  editor.defineTheme(name, {
    base: light ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: 'directive', foreground: gold.slice(1) },
      { token: 'keyword', foreground: light ? '904479' : 'E69FBC' },
      { token: 'type', foreground: type },
      { token: 'call', foreground: call },
      { token: 'attribute', foreground: light ? '266185' : 'ACCFE7' },
      { token: 'tag', foreground: light ? '137271' : '71CFCD' },
      { token: 'string', foreground: light ? '2C7140' : '9DD6A8' },
      { token: 'literal', foreground: number },
      { token: 'number', foreground: number },
      { token: 'comment', foreground: css('muted', '#858585').slice(1) },
    ],
    colors: {
      'editor.background': base,
      'editor.foreground': css('text', '#eaeaea'),
      'editor.lineHighlightBackground': raised,
      'editor.lineHighlightBorder': '#00000000',
      'editorCursor.foreground': gold,
      'editorLineNumber.foreground': css('muted', '#858585'),
      'editorLineNumber.activeForeground': gold,
      'editorIndentGuide.background1': css('line', '#202020'),
      'editorIndentGuide.activeBackground1': css('separator', '#494949'),
      'editor.selectionBackground': light ? '#E6CEA0' : '#554122',
      'editorWidget.background': raised,
      'editorSuggestWidget.selectedBackground': css('surface-hover', '#292929'),
      'editorSuggestWidget.highlightForeground': gold,
      'focusBorder': gold,
    },
  });
  return name;
}

function viewOptions(props: SourceProps): editor.IEditorOptions {
  return { fontSize: props.fontSize, lineHeight: props.fontSize + 8, wordWrap: props.wrap ? 'on' : 'off' };
}

export function mountSource(host: HTMLElement, initial: SourceProps) {
  // Keep the editor surface mounted. Each visited tab owns its model, undo stack and view.
  type Document = { model: editor.ITextModel; view?: editor.ICodeEditorViewState | null };
  const documents = new Map<string, Document>();
  function documentFor(props: SourceProps): Document {
    const key = props.documentId ?? '';
    const cached = documents.get(key);
    if (cached) return cached;
    const model = editor.createModel(props.value, languageIds[props.kind]);
    model.updateOptions({
      tabSize: props.kind === 'Indicator' ? 4 : 2, insertSpaces: true,
      bracketColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false },
    });
    const doc = { model };
    documents.set(key, doc);
    return doc;
  }
  let active = documentFor(initial);
  let model = active.model;
  const instance = editor.create(host, {
    model, theme: themeName(host), ariaLabel: 'Source code',
    placeholder: 'Type or paste code here',
    ...viewOptions(initial), fontFamily: 'Consolas, "Courier New", monospace', fontLigatures: false,
    automaticLayout: true, minimap: { enabled: false }, stickyScroll: { enabled: false },
    padding: { top: 10, bottom: 10 }, lineNumbersMinChars: 3, lineDecorationsWidth: 13,
    glyphMargin: false, folding: false,
    scrollBeyondLastLine: false, overviewRulerLanes: 0, overviewRulerBorder: false,
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, alwaysConsumeMouseWheel: false },
    suggest: { showStatusBar: false }, wordBasedSuggestions: 'off', fixedOverflowWidgets: true,
    tabSize: initial.kind === 'Indicator' ? 4 : 2, detectIndentation: false, insertSpaces: true,
    unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
  });
  const themes = new MutationObserver(() => editor.setTheme(themeName(host)));
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  let props = initial;
  let external = false;
  const content = instance.onDidChangeModelContent(() => {
    if (!external) props.onChange(model.getValue());
  });
  const cursor = instance.onDidChangeCursorPosition(({ position }) => props.onCursor(position.lineNumber, position.column));

  function mark(problem: SourceProps['problem']) {
    if (!problem) return editor.setModelMarkers(model, 'builder', []);
    const { lineNumber, column } = model.validatePosition({ lineNumber: problem.line, column: problem.column });
    const word = model.getWordAtPosition({ lineNumber, column });
    editor.setModelMarkers(model, 'builder', [{
      severity: MarkerSeverity.Error, message: problem.message,
      startLineNumber: lineNumber, startColumn: column, endLineNumber: lineNumber,
      endColumn: Math.max(column + 1, word?.endColumn ?? 1),
    }]);
  }

  function goTo(jump: NonNullable<SourceProps['jump']>) {
    const position = model.validatePosition({ lineNumber: jump.line, column: jump.column });
    instance.setPosition(position);
    instance.revealPositionInCenter(position);
    instance.focus();
  }

  if (initial.problem) mark(initial.problem);
  if (initial.jump) goTo(initial.jump);
  return {
    value: () => model.getValue(),
    sync(next: SourceProps) {
      const prev = props;
      props = next;
      const switching = prev.documentId !== next.documentId;
      if (switching) {
        active.view = instance.saveViewState();
        active = documentFor(next);
        model = active.model;
        instance.setModel(model);
        if (active.view) instance.restoreViewState(active.view);
        if (!next.value) instance.focus();
        const pos = instance.getPosition();
        if (pos) props.onCursor(pos.lineNumber, pos.column);
      }
      if (next.openFiles && (switching || prev.openFiles?.length !== next.openFiles.length)) {
        const ids = new Set(next.openFiles.map(file => file.id));
        for (const [id, doc] of documents) {
          if (doc !== active && !ids.has(id)) {
            doc.model.dispose();
            documents.delete(id);
          }
        }
      }
      if (!switching && prev.kind !== next.kind) {
        editor.setModelLanguage(model, languageIds[next.kind]);
        model.updateOptions({ tabSize: next.kind === 'Indicator' ? 4 : 2 });
      }
      if (prev.fontSize !== next.fontSize || prev.wrap !== next.wrap) instance.updateOptions(viewOptions(next));
      if ((switching || prev.value !== next.value) && model.getValue() !== next.value) {
        external = true;
        try {
          instance.pushUndoStop();
          instance.executeEdits('builder', [{ range: model.getFullModelRange(), text: next.value }]);
          instance.pushUndoStop();
        } finally { external = false; }
      }
      if (switching || prev.problem !== next.problem) mark(next.problem);
      if (switching) instance.render(true);
      if (next.jump && next.jump.id !== prev.jump?.id) goTo(next.jump);
    },
    restoreSelection(start: number, end: number) {
      instance.setSelection(Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end)));
      instance.focus();
    },
    dispose() {
      themes.disconnect();
      cursor.dispose();
      content.dispose();
      instance.dispose();
      for (const doc of documents.values()) doc.model.dispose();
      documents.clear();
    },
  };
}
