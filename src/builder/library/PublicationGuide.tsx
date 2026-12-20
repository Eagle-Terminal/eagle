import { Fragment } from 'react';
import type { PublishDraft } from '../publishDraft.ts';
import type { Publication } from './publications.ts';
import './publication-guide.css';

type Key = [label: string, meaning: string, color?: string, shape?: 'line' | 'bar'];
type ArticleProps = Pick<Publication, 'type' | 'description' | 'tags'> & {
  instructions?: string;
  legendTitle: string;
  legend: readonly Key[];
  notes?: string;
  sections?: readonly { id: string; title: string; body: string }[];
};

function GuideArticle({ type, description, instructions, legendTitle, legend, notes, sections, tags }: ArticleProps) {
  return <article className="el-guide">
    {description.trim() && <>
      <h3>About this {type.toLowerCase()}</h3>
      <p>{description}</p>
    </>}
    {instructions?.trim() && <>
      <h3>How to use</h3>
      <p>{instructions}</p>
    </>}
    {!!legend.length && <>
      <h3>{legendTitle}</h3>
      <dl>
        {legend.map(([label, meaning, color, shape = 'line'], index) => <div key={index}>
          <dt>{color && <span aria-hidden="true" data-shape={shape} style={{ backgroundColor: color }}/>}{label}</dt>
          <dd>{meaning}</dd>
        </div>)}
      </dl>
    </>}
    {notes?.trim() && <>
      <h3>Additional information</h3>
      <p>{notes}</p>
    </>}
    {sections?.map(({ id, title, body }) => <Fragment key={id}>
      {title.trim() && <h3>{title}</h3>}
      {body.trim() && <p>{body}</p>}
    </Fragment>)}
    {!!tags.length && <footer>{tags.map(tag => <span key={tag}>#{tag.replace(/^#/, '')}</span>)}</footer>}
  </article>;
}

// Publish and the public overview render the same author-supplied content.
export function DraftArticle({ draft, type }: { draft: PublishDraft; type: Publication['type'] }) {
  const legend = draft.legend.filter(entry => entry.name.trim() || entry.description.trim());
  return <GuideArticle type={type} description={draft.description} tags={draft.tags} instructions={draft.instructions}
    legendTitle={draft.legendTitle.trim() || 'Legend'}
    legend={legend.map(entry => [entry.name, entry.description, entry.color, entry.shape ?? 'bar'])}
    notes={draft.notes} sections={draft.sections}/>;
}

export function PublicationGuide({ item }: { item: Publication }) {
  if (item.draft) return <DraftArticle type={item.type} draft={item.draft}/>;
  return <GuideArticle type={item.type} description={item.description} tags={item.tags} legendTitle="" legend={[]}/>;
}

export function PublicationAnalysis({ item }: { item: Publication }) {
  if (item.draft) {
    const { notes, sections } = item.draft;
    if (!notes.trim() && !sections.some(section => section.body.trim())) {
      return <p className="eb-library-note">No analysis published yet.</p>;
    }
    return <article className="el-analysis">
      <header><strong>{item.author}</strong><span>v{item.version}</span></header>
      {notes.trim() && <p>{notes}</p>}
      {sections.map(({ id, title, body }) => body.trim() && <Fragment key={id}>
        {title.trim() && <h3>{title}</h3>}
        <p>{body}</p>
      </Fragment>)}
    </article>;
  }
  return <p className="eb-library-note">No analysis published yet.</p>;
}
