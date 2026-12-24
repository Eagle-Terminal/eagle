import { useRef, useState } from 'react';
import { Icon } from '../BuilderToolbar.tsx';
import type { LibraryActions, LibraryComment } from './libraryStore.ts';
import type { Publication } from './publications.ts';
import './publication-comments.css';

const formatDate = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

export function usePublicationComments(item: Publication, comments: readonly LibraryComment[], actions: LibraryActions) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);

  async function submit(removeId?: string) {
    const text = message.trim();
    if (busy || (!removeId && !text)) return;
    setError('');
    setBusy(true);
    try {
      if (removeId) await actions.removeComment(item.id, removeId);
      else {
        await actions.comment(item.id, text);
        setMessage('');
        if (list.current) list.current.scrollTop = 0;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save your change. Try again.');
    } finally { setBusy(false); }
  }

  return {
    count: comments.length,
    content: <div className="el-discussion">
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        <textarea aria-label="Comment text" value={message} onChange={event => setMessage(event.target.value)}
          disabled={busy} maxLength={1000} placeholder="Write a comment…" rows={2}/>
        <div className="eb-toolbar">
          {error ? <span role="alert">{error}</span> :
            <span>{actions.loadSource && !item.localOnly ? 'Comments are visible to other members.' : 'Comments are saved on this browser.'}</span>}
          <button type="submit" className="eb-save" disabled={busy || !message.trim()}>Add comment</button>
        </div>
      </form>
      <ol ref={list} aria-label="Publication comments">
        {comments.map(({ id, text, created, owned, author, byAuthor }) => <li key={id}>
          <div>
            <strong>{author}</strong>
            {(byAuthor ?? (owned && item.owned)) && <span>Author</span>}
            <time dateTime={new Date(created).toISOString()}>{formatDate.format(created)}</time>
            {owned && <button type="button" aria-label="Remove comment" title="Remove comment" disabled={busy}
              onClick={() => void submit(id)}><Icon name="close" size={13}/></button>}
          </div>
          <p>{text}</p>
        </li>)}
      </ol>
    </div>,
  };
}
