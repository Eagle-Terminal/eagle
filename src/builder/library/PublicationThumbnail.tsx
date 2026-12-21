import { memo } from 'react';
import { Icon } from '../BuilderToolbar.tsx';
import type { Publication } from './publications.ts';

export const PublicationThumbnail = memo(function PublicationThumbnail({ item }: { item: Publication }) {
  if (item.thumbnail) return <img alt="" className="el-thumbnail" src={item.thumbnail} loading="lazy"
    style={{ objectFit: 'cover', minWidth: 0 }}/>;
  return <span aria-hidden="true" className="el-thumbnail"
    style={{ display: 'grid', placeItems: 'center' }}><Icon name={item.type} size={22}/></span>;
});
