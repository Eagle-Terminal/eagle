import { MAX_NOTE_IMAGE_LENGTH, validNoteImage } from './marketNotes.ts';

export type CaptureImage = HTMLImageElement | HTMLCanvasElement | SVGSVGElement;
export type CaptureBounds = { left: number; top: number; width: number; height: number };
const svgProperties = ['color', 'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'] as const;

function scaledCanvas(document: Document, width: number, height: number) {
  const scale = Math.min(1, 1000 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}

function encodeCanvas(canvas: HTMLCanvasElement) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const source = canvas.toDataURL('image/webp', .75);
    if (source.length <= MAX_NOTE_IMAGE_LENGTH && validNoteImage(source)) return source;
    const smaller = scaledCanvas(canvas.ownerDocument, canvas.width * .7, canvas.height * .7);
    const context = smaller.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    canvas = smaller;
  }
  throw new Error('Image exceeds the note limit.');
}

export async function prepareNotePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = scaledCanvas(document, bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return encodeCanvas(canvas);
  } finally { bitmap.close(); }
}

async function drawable(element: CaptureImage, draw: (image: CanvasImageSource) => void) {
  if (element.localName !== 'svg') {
    draw(element as HTMLImageElement | HTMLCanvasElement);
    return;
  }
  const svg = element as SVGSVGElement;
  const owner = svg.ownerDocument;
  const view = owner.defaultView!;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const targets = [clone, ...clone.querySelectorAll('*')];
  [svg, ...svg.querySelectorAll('*')].forEach((source, index) => {
    const target = targets[index];
    const computed = view.getComputedStyle(source);
    if (target instanceof view.SVGElement) {
      for (const property of svgProperties) target.style.setProperty(property, computed.getPropertyValue(property));
    }
  });
  clone.querySelectorAll('script, foreignObject').forEach(node => node.remove());
  const { width, height } = svg.getBoundingClientRect();
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const markup = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new view.Image();
    image.src = url;
    await image.decode();
    draw(image);
  } finally { URL.revokeObjectURL(url); }
}

export function overlapBounds(first: CaptureBounds, second: CaptureBounds): CaptureBounds | undefined {
  const left = Math.max(first.left, second.left);
  const top = Math.max(first.top, second.top);
  const width = Math.min(first.left + first.width, second.left + second.width) - left;
  const height = Math.min(first.top + first.height, second.top + second.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : undefined;
}

export async function captureNoteImage(images: CaptureImage[], bounds: CaptureBounds, document: Document, background?: string) {
  const canvas = scaledCanvas(document, bounds.width, bounds.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  context.scale(canvas.width / bounds.width, canvas.height / bounds.height);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, bounds.width, bounds.height);
  }
  let drew = false;
  for (const element of images) {
    const rect = element.getBoundingClientRect();
    if (!overlapBounds(rect, bounds)) continue;
    try {
      await drawable(element, image => context.drawImage(image, rect.left - bounds.left, rect.top - bounds.top, rect.width, rect.height));
      drew = true;
    } catch { /* An image can disappear as the app updates. */ }
  }
  if (!drew) throw new Error('No image or chart in this area.');
  return encodeCanvas(canvas);
}
