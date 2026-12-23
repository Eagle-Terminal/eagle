/// <reference types="vite/client" />
import { editor, MarkerSeverity, Range, Uri } from 'monaco-editor/editor';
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
import { markerMessage, problemColumns, type Problem } from './diagnostics.ts';
import { extensions } from './scripts.ts';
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
      'editorWidget.border': css('line', '#333333'),
      'input.background': base,
      'input.foreground': css('text', '#eaeaea'),
      'inputOption.activeBorder': gold,
      'editor.findMatchBackground': light ? '#E1AF50' : '#88631B',
      'editor.findMatchHighlightBackground': light ? '#F3D69E88' : '#DFAC5140',
      'editorOverviewRuler.findMatchForeground': gold,
      'minimap.findMatchHighlight': gold,
      'editorWarning.foreground': light ? '#A35C00' : '#F6AE4C',
      'editorOverviewRuler.warningForeground': light ? '#A35C00' : '#F6AE4C',
      'minimap.warningHighlight': light ? '#A35C00' : '#F6AE4C',
      'editorInfo.foreground': light ? '#215CB6' : '#68B9FF',
      'editorOverviewRuler.infoForeground': light ? '#215CB6' : '#68B9FF',
      'minimap.infoHighlight': light ? '#215CB6' : '#68B9FF',
      'editorError.foreground': light ? '#B52A3B' : '#FF6676',
      'editorOverviewRuler.errorForeground': light ? '#CA2536' : '#FF435C',
      'minimap.errorHighlight': light ? '#CA2536' : '#FF435C',
      'editorSuggestWidget.selectedBackground': css('surface-hover', '#292929'),
      'editorSuggestWidget.highlightForeground': gold,
      'focusBorder': gold,
    },
  });
  return name;
}

function viewOptions(props: SourceProps): editor.IEditorOptions {
  return { minimap: { enabled: !!props.minimap, maxColumn: 64, renderCharacters: false, size: 'fit' },
    fontSize: props.fontSize, lineHeight: props.fontSize + 8, wordWrap: props.wrap ? 'on' : 'off' };
}

export type SourceDocument = { model: editor.ITextModel; view?: editor.ICodeEditorViewState | null };

export function mountSource(host: HTMLElement, initial: SourceProps, documents: Map<string, SourceDocument>) {
  function documentFor(props: SourceProps, restoring = false): SourceDocument {
    const key = props.documentId ?? '';
    const cached = documents.get(key);
    // A save or reload can replace the active file while Activity is hidden.
    if (cached && (!restoring || cached.model.getValue() === props.value)) return cached;
    cached?.model.dispose();
    // Monaco shows the URI basename in the inline problem widget.
    const uri = Uri.from({ scheme: 'inmemory', path: '/' + crypto.randomUUID() + '/' + props.kind + '.' + extensions[props.kind] });
    const model = editor.createModel(props.value, languageIds[props.kind], uri);
    model.updateOptions({
      tabSize: props.kind === 'Indicator' ? 4 : 2, insertSpaces: true,
      bracketColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false },
    });
    const doc = { model };
    documents.set(key, doc);
    return doc;
  }
  function prune(props: SourceProps) {
    if (!props.openFiles) return;
    const ids = new Set(props.openFiles.map(file => file.id));
    for (const [id, doc] of documents) {
      if (id !== (props.documentId ?? '') && !ids.has(id)) {
        doc.model.dispose();
        documents.delete(id);
      }
    }
  }
  prune(initial);
  let active = documentFor(initial, true);
  let model = active.model;
  const instance = editor.create(host, {
    model, theme: themeName(host), ariaLabel: 'Source code',
    placeholder: 'Type or paste code here',
    ...viewOptions(initial), fontFamily: 'Consolas, "Courier New", monospace', fontLigatures: false,
    automaticLayout: true, stickyScroll: { enabled: false },
    padding: { top: 10, bottom: 10 }, lineNumbersMinChars: 3, lineDecorationsWidth: 13,
    glyphMargin: false, folding: false,
    scrollBeyondLastLine: false, overviewRulerLanes: 2, overviewRulerBorder: false,
    scrollbar: { verticalScrollbarSize: 11, horizontalScrollbarSize: 8, alwaysConsumeMouseWheel: false },
    suggest: { showStatusBar: false }, wordBasedSuggestions: 'off', fixedOverflowWidgets: true,
    tabSize: initial.kind === 'Indicator' ? 4 : 2, detectIndentation: false, insertSpaces: true,
    unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
  });
  if (active.view) instance.restoreViewState(active.view);
  const themes = new MutationObserver(() => editor.setTheme(themeName(host)));
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  let props = initial;
  let external = false;
  const content = instance.onDidChangeModelContent(() => {
    if (!external) props.onChange(model.getValue());
  });
  const cursor = instance.onDidChangeCursorPosition(({ position }) => props.onCursor(position.lineNumber, position.column));

  // Monaco places these hovers in a clipped context view. Anchor them below
  // the search controls, including when Replace expands or the dashboard is zoomed.
  function positionFindTip(event: Event) {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>('.find-widget [aria-label]');
    const widget = control?.closest('.find-widget');
    if (!control || !widget) return;
    const rect = host.getBoundingClientRect();
    const scale = host.clientWidth / rect.width;
    const bounds = control.getBoundingClientRect();
    host.style.setProperty('--find-x', ((bounds.left + bounds.width / 2 - rect.left) * scale) + 'px');
    host.style.setProperty('--find-y', ((widget.getBoundingClientRect().bottom - rect.top) * scale + 4) + 'px');
    host.style.setProperty('--find-width', host.clientWidth + 'px');
  }
  host.addEventListener('pointerover', positionFindTip, true);
  host.addEventListener('focusin', positionFindTip, true);

  const decoration = instance.createDecorationsCollection();
  const ranges = new Map<Problem, Range>();
  function closeProblem() {
    // Removing markers alone leaves Monaco's "stale" peek open.
    instance.getContribution<editor.IEditorContribution & { close(focus: boolean): void }>(
      'editor.contrib.markerController')?.close(false);
  }
  function markerWidth() {
    // Match Monaco's marker popup measurement, including its horizontal scroll allowance.
    const charWidth = instance.getOption(editor.EditorOption.fontInfo).typicalFullwidthCharacterWidth * 0.75;
    return Math.max(20, Math.floor((instance.getLayoutInfo().contentWidth - 16) / charWidth));
  }
  const severity = { error: MarkerSeverity.Error, warning: MarkerSeverity.Warning, info: MarkerSeverity.Info };
  function mark(problems: SourceProps['problems']) {
    ranges.clear();
    const markers: editor.IMarkerData[] = [];
    const lines = new Map<number, editor.IModelDeltaDecoration>();
    const width = markerWidth();
    for (const problem of problems) {
      const line = problem.line;
      if (!line || line < 1 || line > model.getLineCount()) continue;
      const level = problem.severity ?? 'error';
      const { startColumn, endColumn } = problemColumns(model.getLineContent(line), problem.column, problem.endColumn);
      const range = new Range(line, startColumn, line, endColumn);
      ranges.set(problem, range);
      markers.push({ ...range, severity: severity[level], message: markerMessage(problem.message, width) });
      // One background per line. Higher-severity diagnostics are sorted first.
      if (!lines.has(line)) lines.set(line, { range, options: {
        isWholeLine: true, className: 'eb-problem-line eb-level-' + level,
        linesDecorationsClassName: 'eb-problem-gutter eb-level-' + level,
        lineNumberClassName: 'eb-problem-number eb-level-' + level,
      }});
    }
    decoration.set([...lines.values()]);
    editor.setModelMarkers(model, 'builder', markers);
  }

  let previousWidth = markerWidth();
  const resize = instance.onDidLayoutChange(() => {
    const columns = markerWidth();
    if (previousWidth === columns) return;
    previousWidth = columns;
    if (props.problems.length) mark(props.problems);
  });
  if (initial.problems.length || active.view) mark(initial.problems);
  return {
    value: () => model.getValue(),
    find() {
      const controller = instance.getContribution<editor.IEditorContribution & {
        getState(): { isRevealed: boolean }; closeFindWidget(): void;
      }>('editor.contrib.findController');
      if (controller?.getState().isRevealed) {
        controller.closeFindWidget();
        return;
      }
      instance.focus();
      void instance.getAction('actions.find')?.run();
    },
    goToProblem(problem: Problem) {
      instance.layout();
      const range = ranges.get(problem);
      if (!range) return;
      closeProblem();
      instance.focus();
      instance.setPosition(range.getStartPosition());
      instance.revealRangeInCenter(range);
      void instance.getAction('editor.action.marker.next')?.run();
    },
    sync(next: SourceProps) {
      const prev = props;
      props = next;
      const switching = prev.documentId !== next.documentId;
      if (switching) {
        closeProblem();
        mark([]);
        active.view = instance.saveViewState();
        active = documentFor(next);
        model = active.model;
        instance.setModel(model);
        if (active.view) instance.restoreViewState(active.view);
        if (!next.value) instance.focus();
        const pos = instance.getPosition();
        if (pos) props.onCursor(pos.lineNumber, pos.column);
      }
      if (switching || prev.openFiles?.length !== next.openFiles?.length) prune(next);
      if (!switching && prev.kind !== next.kind) {
        editor.setModelLanguage(model, languageIds[next.kind]);
        model.updateOptions({ tabSize: next.kind === 'Indicator' ? 4 : 2 });
      }
      if (prev.fontSize !== next.fontSize || prev.wrap !== next.wrap || prev.minimap !== next.minimap) instance.updateOptions(viewOptions(next));
      if ((switching || prev.value !== next.value) && model.getValue() !== next.value) {
        external = true;
        try {
          instance.pushUndoStop();
          instance.executeEdits('builder', [{ range: model.getFullModelRange(), text: next.value }]);
          instance.pushUndoStop();
        } finally { external = false; }
      }
      if (switching || prev.problems !== next.problems) {
        if (ranges.size) closeProblem();
        mark(next.problems);
      }
      if (switching) instance.render(true);
    },
    restoreSelection(start: number, end: number) {
      instance.setSelection(Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end)));
      instance.focus();
    },
    dispose() {
      active.view = instance.saveViewState();
      host.removeEventListener('pointerover', positionFindTip, true);
      host.removeEventListener('focusin', positionFindTip, true);
      themes.disconnect();
      resize.dispose();
      cursor.dispose();
      content.dispose();
      instance.dispose();
    },
  };
}
