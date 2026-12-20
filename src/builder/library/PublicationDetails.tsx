import { useEffect, useRef, useState } from 'react';
import { sectionLabel } from '../../dashboard/catalog.ts';
import { Icon } from '../BuilderToolbar.tsx';
import { LibraryIcon } from './LibraryIcon.tsx';
import { PublicationGuide } from './PublicationGuide.tsx';
import type { Publication } from './publications.ts';
import '../builder-modes.css';
import '../source-editor.css';
import './publication-details.css';

const views = ['Overview', 'Preview', 'Analysis', 'Comments', 'Code', 'Updates'] as const;
export type PublicationView = typeof views[number];
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' });
const numberFormat = new Intl.NumberFormat('en-US');

function DateLabel({ date }: { date: string }) {
  return <time dateTime={date}>{dateFormat.format(new Date(date))}</time>;
}

export function PublicationByline({ item, following, toggleFollow, comments, openComments, busy }: {
  item: Publication; following: boolean; toggleFollow: () => void; comments: number; openComments: () => void; busy: boolean;
}) {
  return <>
    <div className="el-byline">
      <span className="el-portrait" aria-hidden="true">{Array.from(item.author)[0]?.toUpperCase()}</span>
      <div className="el-author">
        <div><strong>{item.author}</strong>
          {!item.owned && <button type="button" aria-pressed={following} onClick={toggleFollow} disabled={busy}
            title={(following ? 'Unfollow ' : 'Follow ') + item.author}>
            <Icon name={following ? 'check' : 'new'} size={13}/>{following ? 'Following' : 'Follow'}
          </button>}
        </div>
        <span>{item.type} · {sectionLabel(item.section)} <b>v{item.version}</b></span>
      </div>
      <div className="el-publication-stats">
        <span title="Installs"><LibraryIcon name="download"/>{numberFormat.format(item.installs)}</span>
        <span title="Favorites"><LibraryIcon name="star"/>{numberFormat.format(item.stars)}</span>
        <button type="button" title="Comments" aria-label="View comments" onClick={openComments}>
          <LibraryIcon name="comment"/>{numberFormat.format(comments)}
        </button>
      </div>
    </div>
    <div className="el-dates">
      <span>Published <DateLabel date={item.updates.at(-1)!.date}/></span>
      {item.updates.length > 1 && <span>Updated <DateLabel date={item.updates[0].date}/></span>}
    </div>
  </>;
}

export function PublicationTabs({ item, view, change, comments }: {
  item: Publication; view: PublicationView; change: (name: PublicationView) => void; comments: number;
}) {
  return <div className="eb-modes el-tabs" role="group" aria-label="Publication views">
    {views.map(name => !(name === 'Code' && item.protected) &&
      <button key={name} type="button" aria-pressed={name === view} onClick={() => change(name)}>
        {name}{name === 'Comments' && <span> {comments}</span>}
      </button>)}
  </div>;
}

export function Overview({ item, open }: { item: Publication; open: () => void }) {
  return <div className="el-article">
    {item.thumbnail ? <button className="el-cover" type="button" aria-label="Open preview" onClick={open}>
      <img src={item.thumbnail} alt={item.name}/>
      <span>Open preview <LibraryIcon name="launch" size={13}/></span>
    </button> : <div className="eb-toolbar el-copy">
      <button type="button" className="eb-save" aria-label="Open preview" onClick={open}>
        Open preview <LibraryIcon name="launch" size={13}/>
      </button>
    </div>}
    <PublicationGuide item={item}/>
  </div>;
}

export function Updates({ item }: { item: Publication }) {
  return <ol className="el-updates">
    {item.updates.map(update => <li key={update.version}>
      <strong>v{update.version}</strong>
      <DateLabel date={update.date}/>
      <span>{update.description}</span>
    </li>)}
  </ol>;
}

export function PublicationSource({ item }: { item: Publication }) {
  const [copyStatus, setCopyStatus] = useState('');
  const source = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(''), 1800);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copy() {
    if (item.protected) return;
    try {
      await navigator.clipboard.writeText(item.source);
      setCopyStatus('Copied');
    } catch {
      source.current?.focus();
      source.current?.select();
      setCopyStatus('Copy manually');
    }
  }

  if (item.protected) return null;
  return <>
    <div className="eb-toolbar el-copy">
      <button type="button" className="eb-save" aria-label="Copy code" title="Copy code" onClick={copy}>
        <Icon name={copyStatus === 'Copied' ? 'check' : 'copy'} size={13}/>
        <span aria-live="polite">{copyStatus || 'Copy'}</span>
      </button>
    </div>
    <div className="source-editor">
      <textarea ref={source} aria-label="Source code" readOnly spellCheck={false} value={item.source}/>
    </div>
  </>;
}
