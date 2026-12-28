// Detached panels share the opener's account and IAM timer. Keep the original
// document rather than consulting the window after a close or navigation.
const documents = new Set<Document>();
const listeners = new Set<() => void>();

export function hasVisiblePanelWindow() {
  for (const target of documents) if (!target.hidden) return true;
  return false;
}

export function onPanelFocus(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function trackPanelWindow(popup: Window) {
  const target = popup.document;
  documents.add(target);
  function focus() {
    if (!target.hidden) for (const listener of listeners) listener();
  }
  popup.addEventListener('focus', focus);
  target.addEventListener('visibilitychange', focus);
  return () => {
    documents.delete(target);
    popup.removeEventListener('focus', focus);
    target.removeEventListener('visibilitychange', focus);
  };
}
