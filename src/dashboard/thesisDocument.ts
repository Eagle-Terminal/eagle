import { latestThesisDecision, thesisSections, thesisTemplate } from './theses.ts';
import type { Thesis, ThesisAudit } from './theses.ts';

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, character => entities[character]);

export function thesisDocument(report: Thesis, reviews?: readonly ThesisAudit[]) {
  const audit = [...report.audit, ...(reviews ?? [])];
  const template = thesisTemplate(report.template);
  const sections = thesisSections(report).filter(section => section.text.trim()).map(({ title, text }) =>
    `<section><h2>${escape(title)}</h2><p>${escape(text)}</p></section>`).join('');
  const events = audit.map(event => `<tr><td>${escape(event.at)}</td><td>${escape(event.actor)}</td><td>${escape(event.action)}</td><td>${escape(event.comment ?? '')}</td></tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(report.title)}</title><style>
@page{margin:18mm}*{box-sizing:border-box}body{max-width:880px;margin:36px auto;padding:0 20px;font:15px/1.55 system-ui,sans-serif;color:#211d19;background:#fff}
header{border-top:5px solid #aa6d1d;border-bottom:1px solid #d5c6b0;padding:16px 0;margin-bottom:20px}h1{font-size:clamp(24px,5vw,39px);line-height:1.15;margin:6px 0}h2{font-size:15px;margin:0 0 7px}
small,footer{color:#5d554c}.meta{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12px;margin:0}.sections{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.sections p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.sections section{border-top:1px solid #d5c6b0;padding:10px 0}
.sections section:first-child{grid-column:1/-1}.trade .sections,.investment .sections{grid-template-columns:repeat(3,minmax(0,1fr))}.risk .sections section{background:#f8f3ec;padding:12px}.portfolio .sections section:first-child{grid-column:auto;grid-row:span 3}.client header{padding:24px;background:#f8f3ec}.client .sections{display:block}.client .sections section{margin-bottom:14px}
footer{margin-top:24px;padding-top:12px;border-top:2px solid #aa6d1d}table{width:100%;border-collapse:collapse;font-size:12px;overflow-wrap:anywhere}th,td{text-align:left;vertical-align:top;padding:6px;border-bottom:1px solid #ddd}td:last-child{white-space:pre-wrap}
@media(max-width:580px){.sections,.trade .sections,.investment .sections{display:block}.sections section{margin-bottom:12px}}@media print{body{margin:0;padding:0}header,h2{break-after:avoid}}
</style></head>
<body class="${template.id}"><header><small>EAGLE TERMINAL · ${escape(template.name)}</small><h1>${escape(report.title)}</h1>
<p class="meta"><span>Version ${report.revision}</span><span>${latestThesisDecision(reviews ?? report.audit)}</span><span>Source: ${escape(report.source.title)}</span></p></header>
<main class="sections">${sections}</main>
<footer><h2>Audit history</h2><table><thead><tr><th>Date (UTC)</th><th>Reviewer</th><th>Action</th><th>Comment</th></tr></thead><tbody>${events}</tbody></table></footer></body></html>`;
}

export function downloadThesis(report: Thesis, reviews?: readonly ThesisAudit[]) {
  const url = URL.createObjectURL(new Blob([thesisDocument(report, reviews)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (report.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 100) || 'thesis') + '.html';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
