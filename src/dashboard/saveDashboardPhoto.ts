export async function saveDashboardPhoto(dashboard: HTMLElement, name: string) {
  const { toBlob } = await import('html-to-image');
  await dashboard.ownerDocument.fonts?.ready;
  const photo = await toBlob(dashboard, {
    backgroundColor: '#000',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    filter: node => !node.classList?.contains('action-menu') && !node.classList?.contains('apps-catalog'),
  });
  if (!photo) throw new Error('Dashboard image is empty');
  const url = URL.createObjectURL(photo);
  const link = dashboard.ownerDocument.createElement('a');
  link.href = url;
  link.download = 'Eagle-' + name.replace(/[\\/:*?"<>|]/g, '-') + '.png';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
