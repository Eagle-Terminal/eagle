import { useEffect, useRef, useState } from 'react';

const listUrl = 'https://x.com/i/lists/2134025174383022255';
const timelineUrl = 'https://x.com/mbergesch_/lists/2134025174383022255';

type TimelineTheme = 'light' | 'dark';

function timelineDocument(theme: TimelineTheme) {
  const background = theme === 'light' ? '#fff' : '#000';
  const text = theme === 'light' ? '#151515' : '#e5e5e5';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: ${theme}; }
  body { margin: 0; background: ${background}; color: ${text}; font: 12px Arial, sans-serif; }
  a.twitter-timeline { display: inline-block; margin: 8px; color: inherit; }
  iframe.twitter-timeline { display: block; width: 100% !important; height: 100vh !important; }
</style>
<a class="twitter-timeline" href="${timelineUrl}" target="_blank" rel="noopener noreferrer"
  data-theme="${theme}" data-dnt="true" data-chrome="noheader nofooter noborders">View list on X</a>
<script async src="https://platform.twitter.com/widgets.js"></script>
</html>`;
}

export function XFeed() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [theme, setTheme] = useState<TimelineTheme>(() => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const root = frame.current?.ownerDocument.documentElement;
    if (!root) return;
    const update = () => setTheme(root.dataset.theme === 'light' ? 'light' : 'dark');
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    update();
    return () => observer.disconnect();
  }, []);

  return <div className="x-feed">
    <div className="x-feed-actions">
      <button type="button" className="market-compact-button" onClick={() => setRevision(value => value + 1)}>Refresh</button>
      <a href={listUrl} target="_blank" rel="noopener noreferrer">Open on X</a>
    </div>
    <iframe key={revision} ref={frame} title="Eagle list on X"
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={timelineDocument(theme)} />
  </div>;
}
