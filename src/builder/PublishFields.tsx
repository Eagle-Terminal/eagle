import { useEffect, useRef, useState } from 'react';
import { Icon } from './BuilderToolbar.tsx';
import { maxThumbnailLength, validCover } from './library/libraryStore.ts';

export function PublishTags({ tags, setTags }: { tags: string[]; setTags: (tags: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null);

  function add(value: string) {
    const next = [...tags];
    for (const token of value.split(',')) {
      const tag = token.trim().replace(/^#+/, '').trim();
      if (tag && !next.some(item => item.toLowerCase() === tag.toLowerCase())) next.push(tag);
    }
    setTags(next);
    input.current!.value = '';
  }

  return <div>
    <label htmlFor="eb-publish-tag">Tags</label>
    <div className="eb-publish-tags">
      {tags.map(tag => <button key={tag} type="button" aria-label={'Remove tag ' + tag}
        onClick={() => { setTags(tags.filter(item => item !== tag)); input.current?.focus(); }}>
        {tag}<Icon name="close" size={11}/>
      </button>)}
      <input id="eb-publish-tag" ref={input} aria-label="Tags" type="text"
        placeholder={tags.length ? '' : 'Separate with commas'}
        onChange={event => {
          const value = event.currentTarget.value;
          const split = value.lastIndexOf(',');
          if (split < 0 || (event.nativeEvent as InputEvent).isComposing) return;
          add(value.slice(0, split));
          event.currentTarget.value = value.slice(split + 1).trimStart();
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); add(event.currentTarget.value); }
          if (event.key === 'Backspace' && !event.currentTarget.value) setTags(tags.slice(0, -1));
        }}
        onBlur={event => { if (event.currentTarget.value) add(event.currentTarget.value); }}
      />
    </div>
  </div>;
}

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
export type CustomThumbnail = { url: string; file?: File };

// Keep object URLs in the form only. The library must be able to render the
// cover after the dialog is closed and the object URL has been revoked.
export async function publishThumbnail(custom?: CustomThumbnail, generated?: string) {
  const file = custom?.file;
  let url = custom?.url ?? generated;
  if (file) {
    const header = 'data:' + file.type + ';base64,';
    if (header.length + Math.ceil(file.size / 3) * 4 > maxThumbnailLength) {
      throw Error('Choose a thumbnail smaller than 366 KB or reset it.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let data = '';
    for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
    url = header + btoa(data);
  }
  if (!validCover(url)) {
    throw Error('Choose a PNG, JPEG or WebP thumbnail smaller than 366 KB.');
  }
  return url;
}

export function PublishThumbnail({ thumbnail, custom, setCustom }: {
  thumbnail?: string; custom?: CustomThumbnail; setCustom: (image?: CustomThumbnail) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const image = custom?.url ?? thumbnail;
  useEffect(() => () => { if (custom?.file) URL.revokeObjectURL(custom.url); }, [custom]);

  return <div className="eb-publish-thumbnail">
    <span>Thumbnail</span>
    <div className="eb-thumbnail-image">
      {image ? <img alt="Library thumbnail" src={image} onError={() => {
        if (custom) { setCustom(undefined); setError('Could not read the image.'); }
      }}/> : <>
        <Icon name="preview" size={18}/>
        Run the script or choose an image.
      </>}
    </div>
    <div className="eb-thumbnail-actions">
      <input hidden type="file" ref={picker} accept={imageTypes.join(',')} aria-label="Custom thumbnail"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          if (!imageTypes.includes(file.type)) { setError('Choose a JPEG, PNG or WebP image.'); return; }
          setError('');
          setCustom({ url: URL.createObjectURL(file), file });
        }}/>
      <button type="button" onClick={() => picker.current?.click()}>{image ? 'Change image' : 'Choose image'}</button>
      <button type="button" title="Reset thumbnail" aria-label="Reset thumbnail" disabled={!custom}
        onClick={() => { setCustom(undefined); setError(''); }}><Icon name="reset" size={13}/></button>
    </div>
    {error && <span role="alert">{error}</span>}
  </div>;
}
