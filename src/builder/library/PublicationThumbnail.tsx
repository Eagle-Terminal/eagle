import { memo, useEffect, useRef, useState } from 'react';
import type { LibraryView } from './libraryStore.ts';
import { Icon } from '../BuilderToolbar.tsx';
import type { Publication } from './publications.ts';

type CoverProps = { item: Publication; loadCover?: LibraryView['loadCover'] };

export function useCover({ item, loadCover }: CoverProps, visible = true) {
  const [cover, setCover] = useState<{ item: Publication; url?: string }>();
  useEffect(() => {
    if (!visible || !loadCover || item.localOnly || item.thumbnail) { setCover(undefined); return; }
    let active = true;
    void loadCover(item).then(url => { if (active) setCover({ item, url }); });
    return () => { active = false; };
  }, [visible, item, loadCover]);
  return item.thumbnail ?? (cover?.item === item ? cover.url : undefined);
}

export const PublicationThumbnail = memo(function PublicationThumbnail({ item, loadCover }: CoverProps) {
  const node = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const row = node.current?.parentElement;
    if (!loadCover || !row || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(row);
    return () => observer.disconnect();
  }, [loadCover]);
  const url = useCover({ item, loadCover }, visible);
  if (url) return <img alt="" ref={el => { node.current = el; }} className="el-thumbnail" src={url} loading="lazy"
    style={{ objectFit: 'cover', minWidth: 0 }}/>;
  return <span ref={el => { node.current = el; }} aria-hidden="true" className="el-thumbnail"
    style={{ display: 'grid', placeItems: 'center' }}><Icon name={item.type} size={22}/></span>;
});
