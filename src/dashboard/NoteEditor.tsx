import { useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { validTicker, watchLocalDate } from './marketData.ts';
import { MAX_NOTE_HTML_LENGTH } from './marketNotes.ts';
import type { MarketNote } from './marketNotes.ts';

const formatting = [
  { label: 'Negrito', text: 'B', command: 'bold' },
  { label: 'Itálico', text: 'I', command: 'italic' },
  { label: 'Sublinhado', text: 'U', command: 'underline' },
  { label: 'Reduzir fonte', text: 'A−', command: 'fontSize', value: '2' },
  { label: 'Aumentar fonte', text: 'A+', command: 'fontSize', value: '5' },
];
const MAX_IMAGE_URL_LENGTH = 120_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function NoteEditor({ id, note, saved, onEdit }: {
  id: string; note: MarketNote; saved: boolean; onEdit: (fields: Partial<MarketNote>) => Promise<boolean>;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const lastInput = useRef<Partial<MarketNote>>(undefined);
  const pendingBodySaves = useRef(0);
  const [draftTitle, setDraftTitle] = useState<string>();
  const [draftDate, setDraftDate] = useState<string>();
  const [draftColumns, setDraftColumns] = useState<boolean>();
  const [fontColor, setFontColor] = useState('#eaeaea');
  const [importAnchor, setImportAnchor] = useState<HTMLButtonElement>();
  const [status, setStatus] = useState('');
  const titleRevision = useRef(0);
  const selection = useRef<Range | null>(null);
  const twoColumns = draftColumns ?? note.twoColumns ?? false;

  useLayoutEffect(() => {
    const element = editor.current;
    if (!element || pendingBodySaves.current || (lastInput.current && note.text === lastInput.current.text && note.html === lastInput.current.html)) return;
    lastInput.current = undefined;
    if (note.html) element.innerHTML = cleanNoteHtml(note.html);
    else element.textContent = note.text;
  }, [note.html, note.text]);

  function editContent(fields: Partial<MarketNote>) {
    return onEdit({
      ...(!saved && draftDate ? { createdOn: draftDate } : {}),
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
    const fields = { text: text.trim() ? text : '', html: text.trim() || html.includes('<img ') ? html : undefined };
    if (lastInput.current?.text === fields.text && lastInput.current?.html === fields.html) return;
    lastInput.current = fields;
    pendingBodySaves.current++;
    setStatus('');
    void editContent(fields).finally(() => { pendingBodySaves.current--; });
  }

  function focusEditor() {
    const element = editor.current;
    if (!element) return undefined;
    element.focus({ preventScroll: true });
    const current = document.getSelection();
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
    document.execCommand(command, false, value);
    saveBody(element);
  }

  function bulletList(checklist: boolean) {
    const element = focusEditor();
    if (!element) return;
    const selectedList = () => {
      const node = document.getSelection()?.anchorNode;
      const list = (node instanceof Element ? node : node?.parentElement)?.closest('ul');
      return list && element.contains(list) ? list : undefined;
    };
    const list = selectedList();
    if (list && list.hasAttribute('data-checklist') !== checklist) list.toggleAttribute('data-checklist', checklist);
    else {
      document.execCommand('insertUnorderedList');
      if (checklist) selectedList()?.setAttribute('data-checklist', '');
    }
    saveBody(element);
  }

  async function insertPhoto(file: File) {
    if (!IMAGE_TYPES.includes(file.type) || file.size > 12_000_000) {
      setStatus('Escolha uma imagem JPG, PNG ou WebP de até 12 MB.');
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
      if (!document.execCommand('insertImage', false, source)) {
        setStatus('Não foi possível inserir a foto.');
        return;
      }
      saveBody(element);
    } catch {
      setStatus('Não foi possível importar essa foto.');
    }
  }

  return <>
    <div className="market-tools market-note-toolbar" role="group" aria-label="Formatação da nota">
      {formatting.map(({ label, text, command, value }) => <button key={label} type="button" aria-label={label} title={label}
        data-format={command} onPointerDown={event => event.preventDefault()} onClick={() => format(command, value)}>{text}</button>)}
      <input type="color" aria-label="Cor da letra" title="Cor da letra" value={fontColor} onChange={event => {
        const color = event.currentTarget.value;
        setFontColor(color);
        format('foreColor', color);
      }} />
      <button type="button" title="Lista numerada" aria-label="Lista numerada"
        onPointerDown={event => event.preventDefault()} onClick={() => format('insertOrderedList')}>1.</button>
      <button type="button" title="Lista com marcadores" aria-label="Lista com marcadores"
        onPointerDown={event => event.preventDefault()} onClick={() => bulletList(false)}>•</button>
      <button type="button" title="Lista com certinhos" aria-label="Lista com certinhos"
        onPointerDown={event => event.preventDefault()} onClick={() => bulletList(true)}>✓</button>
      {(['Left', 'Center', 'Right'] as const).map((side, index) => {
        const label = ['Alinhar à esquerda', 'Centralizar', 'Alinhar à direita'][index];
        const start = [2, 4, 6][index];
        return <button key={side} type="button" title={label} aria-label={label}
          onPointerDown={event => event.preventDefault()} onClick={() => format(`justify${side}`)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={`M2 4h12M${start} 8h8M2 12h12`} /></svg>
        </button>;
      })}
      <button type="button" title="Duas colunas" aria-label="Duas colunas" aria-pressed={twoColumns} onClick={() => {
        const next = !twoColumns;
        setDraftColumns(next);
        if (saved) void onEdit({ twoColumns: next });
      }}>▥</button>
      <button type="button" title="Importar foto" aria-label="Importar foto" onClick={() => photoInput.current?.click()}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1" /><path d="m3 11 3-3 2 2 2-3 3 4" /></svg>
      </button>
      <input ref={photoInput} type="file" hidden accept={IMAGE_TYPES.join(',')} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void insertPhoto(file);
      }} />
      <button type="button" title="Importar dados do Eagle" aria-label="Importar dados do Eagle"
        aria-haspopup="menu" aria-expanded={Boolean(importAnchor)} onClick={event => setImportAnchor(importAnchor ? undefined : event.currentTarget)}>Eagle</button>
    </div>
    {importAnchor && <ActionMenu anchor={importAnchor} alignEnd label="Importar dados do Eagle" onClose={() => setImportAnchor(undefined)}>
      <button type="button" role="menuitem" disabled>Métricas</button>
      <button type="button" role="menuitem" disabled>Fundamentos</button>
      <p className="empty-list">Disponíveis após a integração dos dados.</p>
    </ActionMenu>}
    <div className="market-note-heading">
      {validTicker(id) && <strong>{id}</strong>}
      <input className="market-note-title" type="text" aria-label="Título da nota" placeholder="Título" maxLength={120}
        value={draftTitle ?? note.title} onChange={async event => {
          const title = event.currentTarget.value;
          const revision = ++titleRevision.current;
          setDraftTitle(title);
          await editContent({ title });
          if (titleRevision.current === revision) setDraftTitle(undefined);
        }} />
      <input type="date" className="market-note-date" aria-label="Editar data da nota"
        value={draftDate ?? note.createdOn ?? watchLocalDate()} onChange={event => {
          const date = event.currentTarget.value;
          if (!date) return;
          setDraftDate(date);
          if (saved) void onEdit({ createdOn: date });
        }} />
    </div>
    {status && <p className="empty-list" role="status">{status}</p>}
    <div ref={editor} className="market-note-editor" contentEditable suppressContentEditableWarning
      data-two-columns={twoColumns || undefined} role="textbox" aria-multiline="true"
      aria-label={validTicker(id) ? 'Anotações deste ativo' : 'Conteúdo da nota'}
      data-placeholder="Escreva uma nota…" onInput={event => saveBody(event.currentTarget)} onBlur={event => {
        const range = document.getSelection();
        selection.current = range?.rangeCount && event.currentTarget.contains(range.getRangeAt(0).commonAncestorContainer)
          ? range.getRangeAt(0).cloneRange() : null;
      }} onPaste={event => {
        event.preventDefault();
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
        if (editor.current) saveBody(editor.current);
      }} onDrop={event => event.preventDefault()} />
  </>;
}

async function preparePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas indisponível');
    let scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const source = canvas.toDataURL('image/webp', .75);
      if (source.length <= MAX_IMAGE_URL_LENGTH) return source;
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
        child.setAttribute('src', source);
        child.setAttribute('alt', 'Foto da nota');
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
