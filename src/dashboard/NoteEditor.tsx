import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { NoteSpreadsheet } from './NoteSpreadsheet.tsx';
import { watchLocalDate } from './marketData.ts';
import { MAX_NOTE_HTML_LENGTH, NOTE_TOOL_GROUPS } from './marketNotes.ts';
import type { MarketNote, NoteToolId } from './marketNotes.ts';

const MAX_IMAGE_URL_LENGTH = 120_000;
type NoteSide = 'left' | 'right';
type EditorBody = { text: string; html?: string };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function NoteEditor({ ticker, note, saved, onEdit, favorites, toggleFavorite, onNewNote, chooseFormat, onSheetCellChange }: {
  chooseFormat?: boolean;
  onSheetCellChange: (cell: string, value: string) => Promise<boolean>;
  ticker?: string; note: MarketNote; saved: boolean; favorites: NoteToolId[]; toggleFavorite: (tool: NoteToolId) => void;
  onEdit: (fields: Partial<MarketNote>) => Promise<boolean>;
  onNewNote?: () => void;
}) {
  const leftEditor = useRef<HTMLDivElement>(null);
  const rightEditor = useRef<HTMLDivElement>(null);
  const activeSide = useRef<NoteSide>('left');
  const photoInput = useRef<HTMLInputElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const lastInput = useRef<Partial<Record<NoteSide, EditorBody>>>({});
  const pendingBodySaves = useRef({ left: 0, right: 0 });
  const [draftTitle, setDraftTitle] = useState<string>();
  const [draftDate, setDraftDate] = useState<string>();
  const [draftColumns, setDraftColumns] = useState<boolean>();
  const [fontColor, setFontColor] = useState('#eaeaea');
  const [toolsAnchor, setToolsAnchor] = useState<HTMLButtonElement>();
  const [importAnchor, setImportAnchor] = useState<HTMLButtonElement>();
  const [status, setStatus] = useState('');
  const [openedPhoto, setOpenedPhoto] = useState<HTMLImageElement>();
  const titleRevision = useRef(0);
  const selection = useRef<Range | null>(null);
  const twoColumns = draftColumns ?? note.twoColumns ?? false;

  useLayoutEffect(() => {
    if (note.sheet) { lastInput.current = {}; return; }
    const editors = [
      { side: 'left', element: leftEditor.current, text: note.text, html: note.html },
      { side: 'right', element: rightEditor.current, text: note.rightText ?? '', html: note.rightHtml },
    ] as const;
    for (const { side, element, text, html } of editors) {
      const last = lastInput.current[side];
      if (!element || pendingBodySaves.current[side] || (last && last.text === text && last.html === html)) continue;
      lastInput.current[side] = { text, html };
      if (html) element.innerHTML = cleanNoteHtml(html);
      else element.textContent = text;
    }
    if (!twoColumns) delete lastInput.current.right;
  }, [note.html, note.text, note.rightHtml, note.rightText, note.sheet, twoColumns]);

  function editContent(fields: Partial<MarketNote>) {
    return onEdit({
      ...(!saved && draftDate ? { updatedOn: draftDate, manualDate: true as const } : {}),
      ...(!saved && draftColumns !== undefined ? { twoColumns: draftColumns } : {}),
      ...fields,
    });
  }

  function saveBody(element: HTMLDivElement) {
    const text = element.innerText ?? element.textContent ?? '';
    const html = cleanNoteHtml(element.innerHTML);
    if (text.length > 5000 || html.length > MAX_NOTE_HTML_LENGTH) {
      setStatus('A nota atingiu o limite de texto ou fotos.');
      return;
    }
    const side = element === rightEditor.current ? 'right' : 'left';
    const fields = { text: text.trim() ? text : '', html: text.trim() || html.includes('<img ') ? html : undefined };
    const previous = lastInput.current[side];
    if (previous?.text === fields.text && previous?.html === fields.html) return;
    lastInput.current[side] = fields;
    pendingBodySaves.current[side]++;
    setStatus('');
    void editContent(side === 'right' ? { rightText: fields.text, rightHtml: fields.html } : fields)
      .finally(() => { pendingBodySaves.current[side]--; });
  }

  function focusEditor() {
    const element = activeSide.current === 'right' ? rightEditor.current ?? leftEditor.current : leftEditor.current;
    if (!element) return undefined;
    element.focus({ preventScroll: true });
    const current = element.ownerDocument.getSelection();
    if (selection.current && element.contains(selection.current.commonAncestorContainer)) {
      current?.removeAllRanges();
      current?.addRange(selection.current);
    }
    selection.current = null;
    return element;
  }

  function format(command: string, value?: string) {
    const element = focusEditor();
    if (!element) return;
    element.ownerDocument.execCommand(command, false, value);
    saveBody(element);
  }

  function bulletList(checklist: boolean) {
    const element = focusEditor();
    if (!element) return;
    const selectedList = () => {
      const node = element.ownerDocument.getSelection()?.anchorNode;
      const list = (node?.nodeType === 1 ? node as Element : node?.parentElement)?.closest('ul');
      return list && element.contains(list) ? list : undefined;
    };
    const list = selectedList();
    if (list && list.hasAttribute('data-checklist') !== checklist) list.toggleAttribute('data-checklist', checklist);
    else {
      element.ownerDocument.execCommand('insertUnorderedList');
      if (checklist) selectedList()?.setAttribute('data-checklist', '');
    }
    saveBody(element);
  }

  async function insertPhoto(file: File) {
    if (!IMAGE_TYPES.includes(file.type) || file.size > 12_000_000) {
      setStatus('Choose a JPG, PNG, or WebP image up to 12 MB.');
      return;
    }
    try {
      const source = await preparePhoto(file);
      const element = focusEditor();
      if (!element) return;
      if (cleanNoteHtml(element.innerHTML).length + source.length + 64 > MAX_NOTE_HTML_LENGTH) {
        setStatus('A nota atingiu o limite de fotos.');
        return;
      }
      insertPhotoInEditor(element, source);
      saveBody(element);
    } catch {
      setStatus('Could not import the photo.');
    }
  }

  const tools: Record<NoteToolId, { label: string; icon: ReactNode; run: (anchor: HTMLButtonElement) => void }> = {
    bold: { label: 'Bold', icon: <strong>B</strong>, run: () => format('bold') },
    italic: { label: 'Italic', icon: <i>I</i>, run: () => format('italic') },
    underline: { label: 'Underline', icon: <u>U</u>, run: () => format('underline') },
    smaller: { label: 'Decrease font size', icon: 'A−', run: () => format('fontSize', '2') },
    larger: { label: 'Increase font size', icon: 'A+', run: () => format('fontSize', '5') },
    color: { label: 'Text color', icon: <span style={{ color: fontColor }}>●</span>, run: () => {
      const input = colorInput.current;
      if (input && typeof input.showPicker === 'function') input.showPicker();
      else input?.click();
    } },
    numbered: { label: 'Numbered list', icon: '1.', run: () => format('insertOrderedList') },
    bullet: { label: 'Bulleted list', icon: '•', run: () => bulletList(false) },
    checklist: { label: 'Checklist', icon: '✓', run: () => bulletList(true) },
    left: { label: 'Align left', icon: <AlignmentIcon start={2} />, run: () => format('justifyLeft') },
    center: { label: 'Center', icon: <AlignmentIcon start={4} />, run: () => format('justifyCenter') },
    right: { label: 'Align right', icon: <AlignmentIcon start={6} />, run: () => format('justifyRight') },
    columns: { label: 'Two columns', icon: '▥', run: () => {
      const next = !twoColumns;
      setDraftColumns(next);
      activeSide.current = 'left';
      focusEditor();
      if (saved) void onEdit({ twoColumns: next }).finally(() => setDraftColumns(current => current === next ? undefined : current));
    } },
    new: { label: 'New', icon: '+', run: () => onNewNote?.() },
    photo: { label: 'Import photo', icon: <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="2" y="3" width="12" height="10" rx="1" /><path d="m3 11 3-3 2 2 2-3 3 4" />
    </svg>, run: () => photoInput.current?.click() },
    eagle: { label: 'Import Eagle data', icon: 'E', run: anchor => setImportAnchor(importAnchor ? undefined : anchor) },
  };

  function renderEditor(side: NoteSide, label: string) {
    return <div ref={side === 'left' ? leftEditor : rightEditor} className="market-note-editor" contentEditable suppressContentEditableWarning
      role="textbox" aria-multiline="true" aria-label={label} data-placeholder="Write a note…"
      onClick={event => {
        const photo = event.target as HTMLImageElement;
        if (photo.tagName === 'IMG') setOpenedPhoto(photo);
      }} onKeyDown={event => {
        const photo = event.target as HTMLImageElement;
        if (photo.tagName === 'IMG' && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          setOpenedPhoto(photo);
        }
      }} onFocus={() => { activeSide.current = side; }} onInput={event => saveBody(event.currentTarget)} onBlur={event => {
        const range = event.currentTarget.ownerDocument.getSelection();
        selection.current = range?.rangeCount && event.currentTarget.contains(range.getRangeAt(0).commonAncestorContainer)
          ? range.getRangeAt(0).cloneRange() : null;
      }} onPaste={event => {
        event.preventDefault();
        event.currentTarget.ownerDocument.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
        saveBody(event.currentTarget);
      }} onDrop={event => event.preventDefault()} />;
  }

  return <>
    <div className="market-tools market-note-toolbar" role="group" aria-label="Note formatting">
      {favorites.filter(tool => tool !== 'new' || onNewNote).map(tool => <button key={tool} type="button" className="market-note-tool-icon" aria-label={tools[tool].label} title={tools[tool].label}
        aria-pressed={tool === 'columns' ? twoColumns : undefined} onPointerDown={event => event.preventDefault()}
        onClick={event => tools[tool].run(event.currentTarget)}>{tools[tool].icon}</button>)}
      <MoreActionsButton label="Note tools" expanded={Boolean(toolsAnchor)}
        onClick={event => setToolsAnchor(toolsAnchor ? undefined : event.currentTarget)} />
      <input ref={colorInput} type="color" tabIndex={-1} aria-label="Text color picker" value={fontColor}
        onChange={event => {
          const color = event.currentTarget.value;
          setFontColor(color);
          format('foreColor', color);
        }} />
      <input ref={photoInput} type="file" hidden accept={IMAGE_TYPES.join(',')} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void insertPhoto(file);
      }} />
    </div>
    {toolsAnchor && <ActionMenu anchor={toolsAnchor} label="Note tools" maxHeight={320} onClose={() => setToolsAnchor(undefined)}>
      {NOTE_TOOL_GROUPS.map(({ label, tools: groupTools }) => <div key={label} role="group" aria-label={label}>
        <div className="section-heading" aria-hidden="true">{label}</div>
        {groupTools.filter(tool => tool !== 'new' || onNewNote).map(tool => {
          const starred = favorites.includes(tool);
          const { label, icon, run } = tools[tool];
          return <div key={tool} className="market-note-tool-row">
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
              run(toolsAnchor);
              setToolsAnchor(undefined);
            }}><span className="market-note-tool-icon" aria-hidden="true">{tool === 'new' ? undefined : icon}</span>{label}</button>
            <button type="button" role="menuitemcheckbox" tabIndex={-1} className="market-note-tool-star"
              aria-label={`Favorite ${label}`} aria-checked={starred} title={starred ? `Unfavorite ${label}` : `Favorite ${label}`}
              onClick={() => toggleFavorite(tool)}>{starred ? '★' : '☆'}</button>
          </div>;
        })}
      </div>)}
    </ActionMenu>}
    {importAnchor && <ActionMenu anchor={importAnchor} alignEnd label="Import Eagle data" onClose={() => setImportAnchor(undefined)}>
      <button type="button" role="menuitem" disabled>Metrics</button>
      <button type="button" role="menuitem" disabled>Fundamentals</button>
      <p className="empty-list">Available once data is connected.</p>
    </ActionMenu>}
    <div className="market-note-heading">
      {ticker && <strong>{ticker}</strong>}
      <input className="market-note-title" type="text" aria-label="Note title" placeholder="Title" maxLength={120}
        value={draftTitle ?? note.title} onChange={async event => {
          const title = event.currentTarget.value;
          const revision = ++titleRevision.current;
          setDraftTitle(title);
          await editContent({ title });
          if (titleRevision.current === revision) setDraftTitle(undefined);
        }} />
      {chooseFormat && <button type="button" className="market-compact-button" aria-label="Spreadsheet format"
        title={note.sheet ? 'Switch to text' : 'Switch to spreadsheet'} aria-pressed={Boolean(note.sheet)}
        onClick={() => void editContent({ sheet: note.sheet ? undefined : {} })}>▦</button>}
      <input type="date" className="market-note-date" aria-label="Edit note date"
        value={draftDate ?? note.updatedOn ?? note.createdOn ?? watchLocalDate()} onChange={event => {
          const date = event.currentTarget.value;
          if (!date) return;
          setDraftDate(date);
          if (saved) void onEdit({ updatedOn: date, manualDate: true }).finally(() => setDraftDate(current => current === date ? undefined : current));
        }} />
    </div>
    {status && <p className="empty-list" role="status">{status}</p>}
    {openedPhoto && <NotePhotoPreview photo={openedPhoto} close={() => setOpenedPhoto(undefined)} />}
    {note.sheet ? <NoteSpreadsheet cells={note.sheet} onChange={onSheetCellChange} /> : <div className="market-note-editors" data-two-columns={twoColumns || undefined}>
      {renderEditor('left', ticker ? 'Notes for this asset' : 'Note content')}
      {twoColumns && renderEditor('right', 'Right note column')}
    </div>}
  </>;
}


function noteImage(image: HTMLImageElement, source: string) {
  image.setAttribute('src', source);
  image.alt = 'Note photo';
  image.tabIndex = 0;
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', 'Open note photo');
  return image;
}

function insertPhotoInEditor(editor: HTMLDivElement, source: string) {
  const document = editor.ownerDocument;
  const selection = document.getSelection();
  const current = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  const range = current && editor.contains(current.commonAncestorContainer) ? current : document.createRange();
  if (range !== current) {
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  const image = noteImage(document.createElement('img'), source);
  if (document.execCommand?.('insertHTML', false, image.outerHTML) &&
      [...editor.querySelectorAll('img')].some(item => item.getAttribute('src') === source)) return;

  range.deleteContents();
  range.insertNode(image);
  range.setStartAfter(image);
  range.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function NotePhotoPreview({ photo, close }: { photo: HTMLImageElement; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (typeof dialog.close === 'function') dialog.close();
      if (photo.isConnected) photo.focus({ preventScroll: true });
    };
  }, [photo]);

  return createPortal(<dialog ref={ref} className="note-photo-preview" aria-label="Note photo" aria-modal="true"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <button type="button" className="market-compact-button" aria-label="Close photo" autoFocus onClick={close}>×</button>
    <img src={photo.src} alt={photo.alt} />
  </dialog>, photo.ownerDocument.body);
}

function AlignmentIcon({ start }: { start: number }) {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d={`M2 4h12M${start} 8h8M2 12h12`} /></svg>;
}

async function preparePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    let scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const source = canvas.toDataURL('image/webp', .75);
      if (source.length <= MAX_IMAGE_URL_LENGTH && imageSource.test(source)) return source;
      scale *= .7;
    }
    throw new Error('Foto excede o limite');
  } finally {
    bitmap.close();
  }
}

const noteTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'DIV', 'P', 'BR', 'FONT', 'SPAN', 'OL', 'UL', 'LI', 'IMG']);
const colors = /^(#[\da-f]{3,8}|rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\))$/i;
const imageSource = /^data:image\/(?:jpeg|png|webp);base64,[\da-z+/]+={0,2}$/i;

function cleanNoteHtml(html: string) {
  const input = document.createElement('template');
  input.innerHTML = html;
  const output = document.createElement('div');

  function copy(node: Node, parent: HTMLElement, depth = 0) {
    if (depth >= 60) { parent.append(node.textContent ?? ''); return; }
    if (node.nodeType === Node.TEXT_NODE) { parent.append(node.textContent ?? ''); return; }
    if (!(node instanceof HTMLElement)) return;
    if (noteTags.has(node.tagName)) {
      const child = document.createElement(node.tagName.toLowerCase());
      if (node.tagName === 'IMG') {
        const source = node.getAttribute('src');
        if (!source || source.length > MAX_IMAGE_URL_LENGTH || !imageSource.test(source)) return;
        noteImage(child as HTMLImageElement, source);
      }
      if (node.tagName === 'FONT') {
        const size = node.getAttribute('size');
        if (size && /^[1-7]$/.test(size)) child.setAttribute('size', size);
      }
      const color = node.getAttribute('color') || node.style.color;
      if (color && colors.test(color)) child.style.color = color;
      const align = node.getAttribute('align') || node.style.textAlign;
      if (align && ['left', 'center', 'right'].includes(align)) child.style.textAlign = align;
      if (node.tagName === 'UL' && node.hasAttribute('data-checklist')) child.setAttribute('data-checklist', '');
      for (const entry of node.childNodes) copy(entry, child, depth + 1);
      parent.append(child);
    } else if (!['SCRIPT', 'STYLE'].includes(node.tagName)) {
      for (const entry of node.childNodes) copy(entry, parent, depth + 1);
    }
  }

  for (const child of input.content.childNodes) copy(child, output);
  return output.innerHTML;
}
