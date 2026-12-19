import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { prepareNotePhoto } from './noteCaptureMedia.ts';
import { teamHandle } from './teams.ts';
import type { TeamCommand, TeamContent, TeamProfile, TeamWorkspace } from './teams.ts';

export type TeamRun = (command: TeamCommand) => Promise<boolean>;
export type TeamDataOption = { id: string; label: string; kind: TeamContent['kind']; read: () => TeamContent };

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const sentTime = new Intl.DateTimeFormat('en', { dateStyle: 'short', timeStyle: 'short' });
const attachmentKinds = { note: 'Notes', watchlist: 'Watchlists', metrics: 'Metrics' } as const;

export function TeamChat({ room, actor, people, messages, unavailable, options, run }: {
  room: string; actor: string; people: TeamProfile[]; messages: Array<TeamWorkspace['messages'][number] & { senderUsername?: string }>; unavailable?: boolean;
  options: TeamDataOption[]; run: TeamRun;
}) {
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [picking, setPicking] = useState(false);
  const [photo, setPhoto] = useState<string>();
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const feed = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachment = options.find(option => option.id === source);

  useEffect(() => {
    const list = feed.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function addPhoto(file: File) {
    if (uploading || sending) return;
    if (!photoTypes.includes(file.type) || file.size > 12_000_000) {
      setPhotoError('Choose a JPG, PNG, or WebP up to 12 MB.');
      return;
    }
    setUploading(true);
    setPhotoError('');
    try { setPhoto(await prepareNotePhoto(file)); }
    catch { setPhotoError('Could not prepare that photo.'); }
    finally { setUploading(false); }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (unavailable || sending || uploading || (!text.trim() && !photo && !attachment)) return;
    setSending(true);
    try {
      if (await run({ type: 'send', room, id: crypto.randomUUID(), sentAt: Date.now(), text, photo, content: attachment?.read() })) {
        setText('');
        setPhoto(undefined);
        setSource('');
        setPicking(false);
        setPhotoError('');
      }
    } finally { setSending(false); }
  }

  return <>
    <div ref={feed} className="team-scroll team-messages" role="log" aria-label="Chat messages" aria-live="polite">
      {unavailable ? <p className="team-empty" role="alert">Could not load this chat.</p> : !messages.length && <p className="team-empty">No messages yet.</p>}
      {messages.map(message => <article key={message.id} className="team-message" data-own={message.senderId === actor || undefined}>
        <header><strong>{message.senderUsername ? '@' + message.senderUsername : teamHandle(people.find(profile => profile.id === message.senderId))}</strong>
          <time dateTime={new Date(message.sentAt).toISOString()}>{sentTime.format(message.sentAt)}</time>
        </header>
        {message.text && <p>{message.text}</p>}
        {message.content && <details>
          <summary>{message.content.title}</summary><p>{message.content.text}</p>
        </details>}
        {message.photo && <img alt="Shared photo" src={message.photo} />}
      </article>)}
    </div>
    <form className="team-form team-compose" onSubmit={event => void send(event)}>
      {picking && <label>Eagle data
        <select value={source} onChange={event => setSource(event.currentTarget.value)}>
          <option value="">{options.length ? 'Choose what to attach' : 'No data to attach'}</option>
          {Object.entries(attachmentKinds).map(([kind, label]) => {
            const group = options.filter(option => option.kind === kind);
            return group.length > 0 && <optgroup key={kind} label={label}>
              {group.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </optgroup>;
          })}
        </select>
      </label>}
      {photo && <div className="team-row team-draft-photo"><img alt="Photo ready to send" src={photo} />
        <button type="button" onClick={() => setPhoto(undefined)}>Remove photo</button></div>}
      {photoError && <p className="team-error" role="alert">{photoError}</p>}
      <textarea aria-label="Message" placeholder="Write a message…" value={text} maxLength={4000} rows={2}
        onChange={event => setText(event.currentTarget.value)} onPaste={event => {
          const image = Array.from(event.clipboardData.files ?? []).find(file => photoTypes.includes(file.type));
          if (image) { event.preventDefault(); void addPhoto(image); }
        }} />
      <div className="team-row">
        <input ref={fileInput} hidden type="file" accept={photoTypes.join(',')} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void addPhoto(file);
        }} />
        <button type="button" disabled={uploading || sending} onClick={() => fileInput.current?.click()}>{uploading ? 'Preparing photo…' : 'Attach photo'}</button>
        <button type="button" aria-expanded={picking} onClick={() => {
          setPicking(!picking);
          if (picking) setSource('');
        }}>Attach Eagle data</button>
        <button type="submit" className="team-primary team-send"
          disabled={unavailable || sending || uploading || (!text.trim() && !photo && !attachment)}>Send</button>
      </div>
    </form>
  </>;
}
