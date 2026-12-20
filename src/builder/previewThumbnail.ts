// Snapshot only the rendered panel. Never execute a script to generate its cover.
const properties = (
  'display position inset z-index box-sizing width height min-width min-height max-width max-height ' +
  'flex flex-flow align-items align-self justify-content gap grid-template-columns grid-template-rows grid-column grid-row ' +
  'margin padding overflow border-top border-right border-bottom border-left border-radius border-collapse border-spacing ' +
  'table-layout vertical-align background-color background-image color color-scheme accent-color opacity visibility ' +
  'font-family font-size font-weight font-style line-height letter-spacing text-align text-transform text-overflow ' +
  'white-space overflow-wrap transform transform-origin zoom fill stroke stroke-width stroke-dasharray stroke-linejoin ' +
  'stroke-linecap fill-opacity stroke-opacity text-anchor dominant-baseline'
).split(' ');

function snapshot(node: Element): HTMLElement | SVGElement | null {
  if (node.matches('style, script, link, iframe, object, embed, img, image, .eb-grip, .action-menu, [hidden]')) return null;
  const css = getComputedStyle(node);
  if (css.display === 'none') return null;
  // A canvas clone has no pixels. Freeze all chart layers, including Pine studies.
  const copy = node instanceof HTMLCanvasElement
    ? Object.assign(new Image(), { src: node.toDataURL() })
    : node.cloneNode(false) as HTMLElement | SVGElement;
  copy.removeAttribute('style');
  for (const key of properties) {
    const value = css.getPropertyValue(key);
    if (value && !value.includes('url(')) copy.style.setProperty(key, value);
  }
  // SVG images use local fallback fonts, so let the title size itself again.
  if (node.matches('.grid-panel-header h2, .grid-panel-header h2 span')) copy.style.width = 'auto';
  if (node instanceof HTMLInputElement) {
    copy.toggleAttribute('checked', node.checked);
  } else if (node instanceof HTMLOptionElement) {
    copy.toggleAttribute('selected', node.selected);
  }
  for (const child of (node.shadowRoot ?? node).childNodes) {
    if (child.nodeType === Node.TEXT_NODE) copy.append(child.cloneNode());
    else if (child instanceof Element) {
      const part = snapshot(child);
      if (part) copy.append(part);
    }
  }
  return copy;
}

export async function previewThumbnail(panel: HTMLElement): Promise<string | undefined> {
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  if (!width || !height || panel.querySelector('.eb-prompt, .eb-warning, [role=alert]')) return;
  try {
    const content = snapshot(panel);
    if (!content) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return;
    const html = new XMLSerializer().serializeToString(content);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + canvas.width + '" height="' + canvas.height +
      '" viewBox="0 0 ' + width + ' ' + height + '"><foreignObject width="100%" height="100%">' +
      html + '</foreignObject></svg>';
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.9);
  } catch {
    // When the browser blocks canvas export, the custom image picker is still available.
    return undefined;
  }
}
