import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, MouseEvent, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ActionMenu } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { watchLocalDate } from './marketData.ts';
import { captureNoteImage, overlapBounds, prepareNotePhoto } from './noteCaptureMedia.ts';
import type { CaptureBounds, CaptureImage } from './noteCaptureMedia.ts';
import { appendNoteContent, MAX_CLIP_IMAGES, MAX_CLIP_TEXT_LENGTH, noteTicker } from './marketNotes.ts';
import type { NoteCaptureContent } from './marketNotes.ts';
import type { JournalNotebook, NotebookEntry } from './journalLibrary.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

type NoteSelection = NoteCaptureContent & { id: string; source: string };
type Point = { x: number; y: number };
type Source = { anchor: HTMLElement; label: string };
type Gesture = Source & { body: HTMLElement; start: Point; area: boolean };
type Capture = Source & { point?: Point; clip?: NoteSelection; paste?: boolean; waiting?: boolean; notice?: string };
const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .action-menu, [role="dialog"]';
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const pointOf = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

function areaOf(first: Point, last: Point): CaptureBounds {
  return { left: Math.min(first.x, last.x), top: Math.min(first.y, last.y),
    width: Math.abs(first.x - last.x), height: Math.abs(first.y - last.y) };
}

function noteName(id: string, note: NotebookEntry) {
  const ticker = noteTicker(id, note);
  return [ticker, note.title.trim()].filter(Boolean).join(' · ') || note.text.trim().slice(0, 60) || 'Untitled note';
}

export function useNoteCapture(notebook: JournalNotebook, apply: ApplyAction) {
  const [capture, setCapture] = useState<Capture>();
  const [armed, setArmed] = useState<Source>();
  const [outline, setOutline] = useState<CaptureBounds>();
  const active = useRef<Gesture>(undefined);
  const ignoreClick = useRef<HTMLElement>(undefined);

  function prepare(where: Capture, text: string, images: (() => Promise<string>)[]) {
    const id = crypto.randomUUID();
    const init = { ...where, paste: false, waiting: true };
    setCapture(init);
    void Promise.allSettled(images.slice(0, MAX_CLIP_IMAGES).map(image => image())).then(results => {
      const pictures = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      const notice = text.length > MAX_CLIP_TEXT_LENGTH ? 'Select less text and try again.' :
        !text && !pictures.length ? 'Try selecting a chart or copying an image and using Paste to Notes.' :
        pictures.length < images.length ? 'Some images could not be captured. You can paste those images into Notes.' : where.notice;
      const clip = text.length <= MAX_CLIP_TEXT_LENGTH && (text || pictures.length)
        ? { id, source: where.label.slice(0, 120), text, images: pictures } : undefined;
      setCapture(current => current === init ? { ...init, waiting: false, clip, notice } : current);
    });
  }

  function selected(gesture: Gesture, point: Point) {
    const doc = gesture.anchor.ownerDocument;
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
    const range = selection.getRangeAt(0);
    if (!gesture.body.contains(range.commonAncestorContainer)) return false;
    const text = selection.toString().trim();
    const images = [...gesture.body.querySelectorAll<HTMLImageElement>('img')]
      .filter(image => range.intersectsNode(image) && image.getBoundingClientRect().width > 0);
    if (!text && !images.length) return false;
    prepare({ anchor: gesture.anchor, label: gesture.label, point }, text,
      images.map(image => () => captureNoteImage([image], image.getBoundingClientRect(), doc)));
    return true;
  }

  function start(event: PointerEvent<HTMLElement>, label: string) {
    ignoreClick.current = undefined;
    active.current = undefined;
    if (event.button !== 0 || (event.isPrimary === false && event.pointerType)) return;
    const anchor = event.currentTarget;
    const target = event.target as Element;
    const body = target.closest<HTMLElement>('.grid-panel-content, .chart-panel');
    if (!body || !anchor.contains(body) || target.closest(editable)) return;
    const area = armed?.anchor === anchor;
    active.current = { anchor, body, label, start: pointOf(event), area };
    if (area) {
      event.stopPropagation();
      event.preventDefault();
      anchor.ownerDocument.getSelection()?.removeAllRanges();
      anchor.setPointerCapture?.(event.pointerId);
    }
  }

  function drag(event: PointerEvent<HTMLElement>) {
    const gesture = active.current;
    if (!gesture?.area || gesture.anchor !== event.currentTarget) return;
    event.stopPropagation();
    setOutline(overlapBounds(areaOf(gesture.start, pointOf(event)), gesture.body.getBoundingClientRect()));
  }

  function cancel() {
    active.current = undefined;
    setOutline(undefined);
  }

  function finish(event: PointerEvent<HTMLElement>) {
    const gesture = active.current;
    if (!gesture || gesture.anchor !== event.currentTarget) return;
    cancel();
    const point = pointOf(event);
    const bounds = areaOf(gesture.start, point);
    if (gesture.area) {
      setArmed(undefined);
      event.stopPropagation();
      ignoreClick.current = gesture.anchor;
      const region = overlapBounds(bounds, gesture.body.getBoundingClientRect());
      const { ownerDocument } = gesture.anchor;
      const visuals = [...gesture.body.querySelectorAll<CaptureImage>('img, canvas, svg')].filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.width >= 24 && rect.height >= 24 && !element.closest('button, [role="menu"]');
      });
      const background = ownerDocument.defaultView?.getComputedStyle(gesture.anchor).backgroundColor;
      prepare({ anchor: gesture.anchor, label: gesture.label, point }, '', region
        ? [() => captureNoteImage(visuals, region, ownerDocument, background)] : []);
    } else if (bounds.width + bounds.height >= 4 && selected(gesture, point)) {
      ignoreClick.current = gesture.anchor;
    }
  }

  function stopSelectionClick(event: MouseEvent<HTMLElement>) {
    if (event.detail === 0 || ignoreClick.current !== event.currentTarget) return;
    ignoreClick.current = undefined;
    event.preventDefault();
    event.stopPropagation();
  }

  function pasted(event: ClipboardEvent, where: Capture) {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain').trim();
    const files = Array.from(event.clipboardData.files ?? []).filter(file => imageTypes.includes(file.type) && file.size <= 12_000_000);
    prepare(where, text, files.map(file => () => prepareNotePhoto(file)));
  }

  function saveClip(clip: NoteSelection, target?: string) {
    const date = watchLocalDate();
    const id = target ?? 'note-' + crypto.randomUUID();
    return apply({ type: 'update-journal-notebook', update: current => {
      const note = current.entries[id];
      if (target && (!note || note.trashed)) return current;
      const entry = note ?? { title: clip.source || 'New note', text: '', createdOn: date };
      return { ...current, entries: { ...current.entries, [id]: {
        ...entry, ...appendNoteContent(entry, clip), ...(!note?.manualDate && { updatedOn: date }),
      } } };
    } });
  }

  return {
    start, drag, finish, cancel, stopSelectionClick,
    arm: (anchor: HTMLElement, label: string) => setArmed(current => current?.anchor === anchor ? undefined : { anchor, label }),
    paste: (anchor: HTMLElement, label: string) => setCapture({ anchor, label, paste: true }),
    disarm: () => { setArmed(undefined); cancel(); },
    isArmed: (panelId: string) => armed?.anchor.dataset.panelId === panelId,
    overlay: <>
      {armed && outline && createPortal(<div className="note-capture-area" aria-hidden="true" style={outline} />, armed.anchor.ownerDocument.body)}
      {capture && createPortal(<CaptureMenu key={capture.clip?.id ?? (capture.paste ? 'paste' : 'prepare')} capture={capture}
        notebook={notebook} cancel={() => setCapture(undefined)} save={saveClip} onPaste={event => pasted(event, capture)} />,
      capture.anchor.ownerDocument.body)}
    </>,
  };
}

function CaptureMenu({ capture, notebook, cancel, save, onPaste }: {
  capture: Capture; notebook: JournalNotebook; cancel: () => void;
  save: (clip: NoteSelection, target?: string) => Promise<boolean>; onPaste: (event: ClipboardEvent) => void;
}) {
  const pasteField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { pasteField.current?.focus({ preventScroll: true }); }, []);
  const [choose, setChoose] = useState(false);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const targets = Object.entries(notebook.entries).filter(([, note]) => !note.trashed)
    .sort(([, first], [, second]) => (second.updatedOn ?? '').localeCompare(first.updatedOn ?? ''));
  const clip = capture.clip;

  async function submit(target?: string) {
    if (!clip || saving) return;
    setFailed(false);
    setSaving(true);
    try {
      if (await save(clip, target)) cancel();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  return <ActionMenu anchor={capture.anchor} point={capture.point} dialog dismissOnAnchor label="Save to Notes" maxHeight={300} onClose={cancel}>
    <div className="note-capture-menu">
      {capture.paste && <textarea ref={pasteField} aria-label="Paste copied content" placeholder="Paste copied text or an image here" onPaste={onPaste} />}
      {capture.waiting && <p role="status">Preparing capture…</p>}
      {capture.notice && <p role="status">{capture.notice}</p>}
      {clip && <>
        <p className="note-capture-summary">{clip.text || `${clip.images.length} ${clip.images.length === 1 ? 'image' : 'images'}`}</p>
        <button type="button" disabled={saving} onClick={() => void submit()}>New note</button>
        {targets.length > 0 && <button type="button" disabled={saving} aria-expanded={choose}
          onClick={() => setChoose(previous => !previous)}>Add to existing note</button>}
        {choose && <>
          <SearchField label="Find a note" value={query} onChange={setQuery} />
          {targets.filter(([id, note]) => normalizeSearch(noteName(id, note)).includes(normalizeSearch(query))).map(([id, note]) =>
            <button type="button" disabled={saving} key={id} onClick={() => void submit(id)}>{noteName(id, note)}</button>)}
        </>}
      </>}
      {failed && <p role="alert">Could not save this capture. Try a smaller selection or a different note.</p>}
      <button type="button" disabled={saving} onClick={cancel}>Cancel</button>
    </div>
  </ActionMenu>;
}
