import { languages, Range } from 'monaco-editor/editor';
import { baseWatchMetrics } from '../dashboard/marketData.ts';
import { sdkEntries } from './sdkEntries.ts';
import type { SourceProps } from './SourceEditor.tsx';

export const languageIds = { Panel: 'eagle-jsx', Indicator: 'eagle-pine', Metric: 'eagle-metric' };

const number = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const script: languages.IMonarchLanguage = {
  defaultToken: '',
  tokenizer: {
    root: [
      [/(\/\/@\w+)(.*)/, ['directive', 'comment']],
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?/, 'string'],
      [/<\/?[A-Za-z][\w.]*/, 'tag'],
      [/\b(?:function|return|const|let|var|if|else|of|in|while|switch|case|break|continue|new|typeof|import|export|default|from|int|float|bool|color|string|type|method|for|to|by|and|or|not)\b/, 'keyword'],
      [/\b(?:true|false|null|undefined|na)\b/, 'literal'],
      [/\b(?:Eagle|eagle|ui|ta|input|request|syminfo|theme|layout|controls|state|bars|symbol|period|open|high|low|close|volume)\b/, 'type'],
      [/[a-zA-Z_$][\w$]*(?=\s*\()/, 'call'],
      [/[a-zA-Z_$][\w$]*(?=\s*[:=](?![=>]))/, 'attribute'],
      [/[a-zA-Z_$][\w$]*/, 'identifier'],
      [number, 'number'],
      [/[{}()[\]]/, '@brackets'],
      [/[.,:;]/, 'delimiter'],
    ],
    comment: [[/\*\//, 'comment', '@pop'], [/[^*]+|\*/, 'comment']],
  },
};
const metric: languages.IMonarchLanguage = {
  defaultToken: '',
  tokenizer: { root: [
    [/\b(?:TRUE|FALSE|RETURN|true|false|return)\b/, 'keyword'],
    [/[a-zA-Z_]\w*/, 'type'],
    [number, 'number'],
    [/[()]/, '@brackets'],
  ] },
};

const globals = {
  Panel: ['Panel', 'Eagle', 'eagle', 'ui', 'ta', 'bars', 'universe', 'symbol', 'period', 'state', 'controls', 'theme',
    'Eagle.Toolbar', 'Eagle.Metric', 'Eagle.Button', 'Eagle.IconButton', 'Eagle.Card', 'Eagle.Split', 'Eagle.Divider',
    'eagle.query', 'eagle.describe', 'eagle.component', 'ta.sma', 'ta.rsi', 'ta.macd', 'ta.bb', 'ta.atr',
    'layout', 'width', 'height', 'onClick', 'onChange', 'style', 'theme.accent', 'theme.surface', 'theme.background',
    'theme.text', 'theme.muted', 'theme.positive', 'theme.negative', 'theme.border', 'layout.width', 'layout.height',
    'layout.narrow', 'layout.compact', 'layout.short'],
  Indicator: ['open', 'high', 'low', 'close', 'volume', 'ta', 'plot', 'indicator', 'input.int', 'input.float', 'input.source',
    'ta.sma', 'ta.ema', 'ta.rsi', 'ta.macd', 'ta.bb', 'ta.atr', 'ta.pivothigh', 'ta.pivotlow', 'request.security'],
  Metric: [...baseWatchMetrics, 'TRUE', 'FALSE'],
};

export function registerLanguage(kind: SourceProps['kind']) {
  const id = languageIds[kind];
  languages.register({ id });
  languages.setMonarchTokensProvider(id, kind === 'Metric' ? metric : script);
  languages.setLanguageConfiguration(id, {
    comments: kind === 'Metric' ? undefined : { lineComment: '//' },
    brackets: [['(', ')'], ['{', '}'], ['[', ']']],
    autoClosingPairs: ['()', '{}', '[]', '""', "''"].map(([open, close]) => ({
      open, close, notIn: ['string', 'comment'],
    })),
  });

  // Complete one segment at a time, using the same entries as the SDK reference.
  const entries = new Map(sdkEntries.filter(item => item.kind === kind).map(item => [item.name, item]));
  const options = new Set([...globals[kind], ...entries.keys()]);
  languages.registerHoverProvider(id, {
    provideHover(model, { lineNumber, column }) {
      for (const match of model.getLineContent(lineNumber).matchAll(/\w+(?:\.\w+)*/g)) {
        const start = match.index + 1;
        if (column < start || column > start + match[0].length) continue;
        const entry = entries.get(match[0]);
        if (!entry) return;
        return {
          range: new Range(lineNumber, start, lineNumber, start + match[0].length),
          contents: [{ value: entry.description }, { value: '~~~\n' + entry.code + '\n~~~' }],
        };
      }
    },
  });
  languages.registerCompletionItemProvider(id, {
    triggerCharacters: kind === 'Metric' ? [] : ['.'],
    provideCompletionItems(model, { lineNumber, column }) {
      const line = model.getLineContent(lineNumber);
      const before = line.slice(0, column - 1);
      const prefix = before.match(/[\w.]*$/)?.[0] ?? '';
      const namespace = prefix.slice(0, prefix.lastIndexOf('.') + 1);
      const range = new Range(lineNumber, column - prefix.length + namespace.length,
        lineNumber, column + (line.slice(column - 1).match(/^\w+/)?.[0].length ?? 0));
      const labels = new Set([...options].filter(key => key.startsWith(namespace))
        .map(key => key.slice(namespace.length).split('.')[0]));
      return { suggestions: [...labels].map(label => {
        const entry = entries.get(namespace + label);
        return {
          label, insertText: label, range, detail: entry?.group ?? kind,
          documentation: entry?.description,
          kind: kind === 'Metric' ? languages.CompletionItemKind.Field :
            entry ? languages.CompletionItemKind.Function : languages.CompletionItemKind.Variable,
        };
      }) };
    },
  });
}
