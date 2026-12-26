import { useState } from 'react';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { JournalChart } from './JournalChart.tsx';
import type { JournalShareData } from './journalShare.ts';

export function JournalGuestLibrary({ data, kind }: {
  data: JournalShareData; kind: 'notes' | 'journal-notebook' | 'journal-model-books';
}) {
  const [query, setQuery] = useState('');
  const term = normalizeSearch(query);
  const notes = kind === 'journal-notebook' ? data.notebook : data.notes;
  const readingBooks = kind === 'journal-model-books';
  const books = (data.books ?? []).filter(book =>
    normalizeSearch([book.title, book.description, ...book.examples.map(example => example.title)].join(' ')).includes(term));
  const found = (notes ?? []).filter(note => normalizeSearch(note.title + ' ' + note.text).includes(term));
  return <section className="journal-trades journal-guest-library" aria-label="Shared entries">
    <div className="journal-bar"><SearchField label={readingBooks ? 'Search model books' : 'Search notes'} placeholder="Search"
      value={query} onChange={setQuery} /></div>
    {!readingBooks && found.map(note => <details key={note.id}>
      <summary>{note.title || 'Untitled note'}</summary>
      <p>{note.text}</p>
      {note.rightText && <p>{note.rightText}</p>}
      {!!note.sheet && <dl className="journal-guest-sheet">
        {Object.entries(note.sheet).map(([cell, value]) => <div key={cell}><dt>{cell}</dt><dd>{value}</dd></div>)}
      </dl>}
    </details>)}
    {readingBooks && books.map(book => <details key={book.id}>
      <summary>{book.title}</summary>
      <p>{book.description}</p>
      {book.examples.map(example => <section key={example.id}>
        <h3>{example.title}</h3><p>{example.notes}</p>
        {example.snapshot && <JournalChart points={example.snapshot.prices} label={example.snapshot.ticker} />}
      </section>)}
    </details>)}
    {!(readingBooks ? books.length : found.length) && <p className="journal-muted">{term ? 'No matching entries.' : 'No entries shared.'}</p>}
  </section>;
}
