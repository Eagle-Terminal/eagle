import { imageSource, MAX_IMAGE_URL_LENGTH } from './notePhoto.ts';

export function noteImage(image: HTMLImageElement, source: string) {
  image.setAttribute('src', source);
  image.alt = 'Note photo';
  image.tabIndex = 0;
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', 'Open note photo');
  return image;
}

const noteTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'DIV', 'P', 'BR', 'FONT', 'SPAN', 'OL', 'UL', 'LI', 'IMG']);
const colors = /^(#[\da-f]{3,8}|rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\))$/i;

export function cleanNoteHtml(html: string) {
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
