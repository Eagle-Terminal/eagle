import { sectionLabel } from '../dashboard/catalog.ts';
import { Icon } from './BuilderToolbar.tsx';
import { LibraryIcon } from './library/LibraryIcon.tsx';
import { DraftArticle } from './library/PublicationGuide.tsx';
import type { PublishDraft } from './publishDraft.ts';
import type { Project } from './scripts.ts';
import './library/publication-details.css';
import './publish-preview.css';

type Props = {
  draft: PublishDraft;
  author: string;
  thumbnail?: string;
  type: Project['type'];
};

export function PublishPreview({ draft, author, thumbnail, type }: Props) {
  const name = draft.name.trim() || 'Untitled ' + type.toLowerCase();
  const by = author.trim() || 'You';
  return <section className="el-publication eb-publish-preview" aria-label="Publication preview">
    <div className="el-actions eb-toolbar">
      <h2>{name}</h2>
      <span className="el-access">
        {draft.protected ? <LibraryIcon name="lock" size={13}/> : <Icon name="code" size={14}/>}
        {draft.protected ? 'Protected source' : 'Open source'}
      </span>
    </div>
    <div className="el-byline">
      <span className="el-portrait" aria-hidden="true">{Array.from(by)[0].toUpperCase()}</span>
      <div className="el-author">
        <strong>{by}</strong>
        <span>{type} · {sectionLabel(draft.section)}</span>
      </div>
    </div>
    {thumbnail && <img className="eb-publish-cover" src={thumbnail} alt={name}/>}
    <DraftArticle type={type} draft={draft}/>
  </section>;
}
