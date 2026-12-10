import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { modelBookPresets, modelPresetMarks } from './journalPresets.ts';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { emptyModelBooks, journalDateLabel, journalTags } from './journalLibrary.ts';
import type { JournalSnapshot, ModelBook, ModelExample } from './journalLibrary.ts';
import type { MarketHistory } from './marketHistory.ts';
import { SnapshotPicker } from './JournalSnapshot.tsx';
import { JournalChart } from './JournalChart.tsx';

const moveFormat = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });

function exampleMove(example: ModelExample) {
  const values = example.snapshot.prices;
  if (values.length < 2) return undefined;
  const change = (values[values.length - 1].value / values[0].value - 1) * 100;
  return { label: moveFormat.format(change) + '%', tone: change === 0 ? undefined : change > 0 ? 'up' : 'down' };
}

function ExampleEditor({ example, books, book, apply, onClose }: {
  example: ModelExample; books: ModelBook[]; book: ModelBook; apply: ApplyAction; onClose: () => void;
}) {
  const [status, setStatus] = useState('');
  return <form className="journal-form" onSubmit={async event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    const destination = value('book');
    const changes = { title: value('title'), tags: journalTags(value('tags')), notes: value('notes') };
    if (!changes.title) return;
    const saved = await apply({ type: 'update-journal-model-books', update: state => {
      const current = state.find(item => item.id === book.id)?.examples.find(item => item.id === example.id);
      if (!current || !state.some(item => item.id === destination)) return state;
      const next = { ...current, ...changes };
      if (destination === book.id) return state.map(item => item.id === book.id ? {
        ...item, examples: item.examples.map(entry => entry.id === next.id ? next : entry),
      } : item);
      return state.map(item => item.id === destination ? { ...item, examples: [...item.examples, next] } : item.id === book.id ? {
        ...item, examples: item.examples.filter(entry => entry.id !== next.id),
      } : item);
    } });
    if (saved) onClose();
    else setStatus('Could not save this example');
  }}>
    <div className="journal-form-pair">
      <label>Title<input name="title" defaultValue={example.title} maxLength={120} required /></label>
      <label>Book<select name="book" defaultValue={book.id}>{books.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    </div>
    <label>Tags<input name="tags" defaultValue={example.tags.join(', ')} maxLength={500} placeholder="Separate with commas" /></label>
    <label>Notes<textarea name="notes" defaultValue={example.notes} maxLength={4000} rows={3} /></label>
    <div className="journal-bar"><button type="submit" className="journal-primary">Save Example</button>
      <button type="button" onClick={onClose}>Cancel</button>{status && <span role="status">{status}</span>}</div>
  </form>;
}

export function ModelBooksPanel({ books = emptyModelBooks, apply, history, symbol, demo, readOnly }: {
  books?: ModelBook[]; apply: ApplyAction; history?: MarketHistory; symbol?: string; demo?: boolean; readOnly?: boolean;
}) {
  const [view, setView] = useState<'books' | 'presets'>(books.length ? 'books' : 'presets');
  const [mode, setMode] = useState<'books' | 'tags'>('books');
  const [selected, setSelected] = useState<string>();
  const [tag, setTag] = useState<string>();
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [snapshotAnchor, setSnapshotAnchor] = useState<HTMLButtonElement>();
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string>();
  const [selectedExample, setSelectedExample] = useState<string>();
  const sources = view === 'presets' ? modelBookPresets : books;
  const book = sources.find(item => item.id === selected) ?? sources[0];
  const tags = [...new Set(sources.flatMap(item => item.examples.flatMap(entry => entry.tags)))].sort();
  const activeTag = tag && tags.includes(tag) ? tag : tags[0];
  const matches = mode === 'tags' ? sources.flatMap(source => source.examples
    .filter(example => activeTag && example.tags.includes(activeTag)).map(example => ({ source, example })))
    : (book?.examples ?? []).map(example => ({ source: book, example }));
  const search = normalizeSearch(query);
  const entries = matches.filter(({ example }) => normalizeSearch([example.title, example.snapshot.ticker, ...example.tags].join(' ')).includes(search));

  const exampleIndex = Math.max(0, entries.findIndex(item => item.example.id === selectedExample));
  const current = entries[exampleIndex];
  const example = current?.example;
  const move = example && exampleMove(example);

  async function addBook(title: string, description: string, examples: ModelExample[] = []) {
    const id = crypto.randomUUID();
    const saved = await apply({ type: 'update-journal-model-books', update: state =>
      state.some(item => item.title.toLowerCase() === title.toLowerCase()) ? state
        : [...state, { id, title, description, examples: examples.map(example => ({ ...example, id: crypto.randomUUID() })) }] });
    setNotice(saved ? '' : 'Could not create this book. Choose a unique title.');
    if (saved) {
      setAnchor(undefined);
      setSelected(id);
      setView('books');
      setMode('books');
    }
  }

  function addSnapshot(snapshot: JournalSnapshot) {
    if (!book) return Promise.resolve(false);
    const example: ModelExample = { id: crypto.randomUUID(), title: snapshot.ticker, notes: '', tags: [], snapshot };
    return apply({ type: 'update-journal-model-books', update: state => state.some(item => item.id === book.id)
      ? state.map(item => item.id === book.id ? { ...item, examples: [...item.examples, example] } : item) : state });
  }

  return <section className="journal-model-books" aria-label="Model Books">
    <aside className="journal-library-navigation">
      {!readOnly && <button type="button" className="journal-primary" onClick={event => { setNotice(''); setAnchor(event.currentTarget); }}>+ New Book</button>}
      <div className="journal-switch" role="group" aria-label="Model Book library">
        <button type="button" aria-pressed={view === 'books'} onClick={() => setView('books')}>{readOnly ? 'Demo Books' : 'My Books'}</button>
        <button type="button" aria-pressed={view === 'presets'} onClick={() => setView('presets')}>Presets</button>
      </div>
      <div className="journal-switch" role="group" aria-label="Browse Model Books">
        <button type="button" aria-pressed={mode === 'books'} onClick={() => setMode('books')}>Books</button>
        <button type="button" aria-pressed={mode === 'tags'} onClick={() => setMode('tags')}>Tags</button>
      </div>
      <div className="journal-library-list">
        {mode === 'books' ? sources.map(item => <button key={item.id} type="button"
          aria-pressed={item.id === book?.id} onClick={() => { setSelected(item.id); setSelectedExample(undefined); }}>{item.title}<small>{item.examples.length}</small></button>)
          : tags.map(item => <button key={item} type="button" aria-pressed={item === activeTag} onClick={() => setTag(item)}>{item}</button>)}
      </div>
    </aside>
    <div className="journal-model-feed">
      <div className="journal-bar">
        <strong>{mode === 'tags' ? activeTag ?? 'Tags' : book?.title ?? 'My Model Books'}</strong>
        <span className="journal-muted">{entries.length} {entries.length === 1 ? 'example' : 'examples'}</span>
        <SearchField value={query} onChange={setQuery} label="Search examples" placeholder="Search examples" />
        {!readOnly && mode === 'books' && book && (view === 'books'
          ? <button type="button" className="journal-primary" onClick={event => setSnapshotAnchor(event.currentTarget)}>Add Chart</button>
          : <button type="button" onClick={() => void addBook(book.title, book.description, book.examples)}>Copy Preset</button>)}
      </div>
      {mode === 'books' && book?.description && <p className="journal-book-description">{book.description}</p>}
      {notice && !anchor && <p role="status" className="journal-empty">{notice}</p>}
      {!entries.length && <p className="journal-empty">{book ? 'No saved charts in this view.' : 'Create a book to save your setups.'}</p>}
      {current && example && <article className="journal-example" key={example.id} aria-label={example.title}>
        <div className="journal-bar">
          <strong>{example.title}</strong><span className="journal-muted">{example.snapshot.ticker} · 1D · {journalDateLabel(example.snapshot.capturedOn)}</span>
          {example.snapshot.demo && <span className="journal-pill">Demo data</span>}
          {move && <span className="journal-example-move" title="Change across the saved window" data-tone={move.tone}>{move.label}</span>}
          {entries.length > 1 && <div className="journal-switch journal-example-navigation" role="group" aria-label="Example pages">
            <button type="button" aria-label="Previous example" disabled={exampleIndex === 0}
              onClick={() => setSelectedExample(entries[exampleIndex - 1].example.id)}>‹</button>
            <span aria-live="polite">{exampleIndex + 1} of {entries.length}</span>
            <button type="button" aria-label="Next example" disabled={exampleIndex >= entries.length - 1}
              onClick={() => setSelectedExample(entries[exampleIndex + 1].example.id)}>›</button>
          </div>}
          {!readOnly && view === 'books' && <button type="button" aria-expanded={editing === example.id}
            onClick={() => setEditing(editing === example.id ? undefined : example.id)}>Edit Example</button>}
        </div>
        {(example.notes || example.tags.length > 0) && <div className="journal-book-description">
          {example.notes && <p>{example.notes}</p>}{example.tags.map(value => <span className="journal-pill" key={value}>{value}</span>)}
        </div>}
        <JournalChart label={example.title + ' daily chart'} points={example.snapshot.prices} marks={modelPresetMarks(example.snapshot)} />
        {view === 'books' && editing === example.id && <ExampleEditor key={example.id + current.source.id} books={books} book={current.source}
          example={example} apply={apply} onClose={() => setEditing(undefined)} />}
      </article>}
    </div>
    {anchor && <ActionMenu anchor={anchor} dialog label="New Model Book" onClose={() => setAnchor(undefined)}>
      <form className="journal-form" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const title = String(fields.get('title') ?? '').trim();
        if (title) void addBook(title, String(fields.get('description') ?? '').trim());
      }}>
        <label>Book Title<input name="title" maxLength={120} required /></label>
        <label>Description<textarea name="description" rows={3} maxLength={4000} /></label>
        {notice && <span role="alert">{notice}</span>}
        <div className="journal-bar"><button type="submit" className="journal-primary">Create Book</button></div>
      </form>
    </ActionMenu>}
    {snapshotAnchor && <ActionMenu anchor={snapshotAnchor} alignEnd dialog label="Add Chart to Model Book" onClose={() => setSnapshotAnchor(undefined)}>
      <SnapshotPicker history={history} initial={symbol} demo={demo} onSave={addSnapshot} onCancel={() => setSnapshotAnchor(undefined)} />
    </ActionMenu>}
  </section>;
}
