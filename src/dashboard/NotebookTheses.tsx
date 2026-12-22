import { useState } from 'react';
import type { ReactNode } from 'react';
import { saveThesisReview, sendTeamCommand } from '../accounts/teamService.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import type { NotebookEntry } from './journalLibrary.ts';
import { downloadThesis } from './thesisDocument.ts';
import { latestThesisDecision, parseSharedThesis, thesisDecisions, thesisSections, thesisTemplate, thesisTemplates, validThesis } from './theses.ts';
import type { Thesis, ThesisAudit, ThesisDecision, ThesisDraft } from './theses.ts';
import { memberRole } from './teams.ts';
import type { Team, TeamProfile } from './teams.ts';
import { useRemoteDirectory, useRemoteThesisReviews } from './useRemoteTeam.ts';
import './notebookTheses.css';

export type ThesisSource = { id: string; note: NotebookEntry };

function auditEvent(actor: string, action: ThesisAudit['action'], comment?: string): ThesisAudit {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), actor, action, comment };
}

function fromNote(note: NotebookEntry): ThesisDraft {
  const cells = Object.entries(note.sheet ?? {}).map(([cell, value]) => `${cell}: ${value}`).join('\n');
  return { title: note.title.trim(), template: 'brief', body: [note.text, note.rightText, cells].filter(Boolean).join('\n\n'), fields: ['', ''] };
}

function ReportHeading({ draft, title, caption, source }: { draft: ThesisDraft; title: ReactNode; caption: string; source: string }) {
  return <header><span>{thesisTemplate(draft.template).name} · {caption}</span>{title}
    <small>Source note: {source}</small>
  </header>;
}

function ReportSections({ draft, change }: { draft: ThesisDraft; change?: (draft: ThesisDraft) => void }) {
  return <div className="thesis-report-sections">{thesisSections(draft).map(({ title, text }, index) => <section key={index}>
    {change ? <>
      <input className="thesis-section-title" aria-label={`Section ${index + 1} title`} placeholder={title}
        value={draft.sectionTitles?.[index] ?? ''} maxLength={80} onChange={event => {
          const value = event.currentTarget.value;
          const sections = Math.max(draft.fields.length + 1, draft.sectionTitles?.length ?? 0);
          change({ ...draft, sectionTitles: Array.from({ length: sections }, (_, position) =>
            position === index ? value : draft.sectionTitles?.[position] ?? '') });
        }} />
      <textarea aria-label={title} value={text} placeholder="Write here…" rows={index === 0 ? 5 : 3}
        maxLength={index === 0 ? 40_000 : 5000} onChange={event => {
          const value = event.currentTarget.value;
          change(index === 0 ? { ...draft, body: value } : { ...draft, fields: draft.fields.map((field, position) => position === index - 1 ? value : field) });
        }} />
    </> : <><h3>{title}</h3><p>{text || '—'}</p></>}
  </section>)}</div>;
}

function ThesisEditor({ initial, sourceTitle, save, close }: {
  initial: ThesisDraft; sourceTitle: string; save: (draft: ThesisDraft) => Promise<boolean>; close: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const layout = thesisTemplate(draft.template);
  const extraFields = draft.fields.slice(layout.fields.length);
  return <form className="notebook-thesis-editor thesis-compose" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try { setError(!await save({ ...draft, title: draft.title.trim() })); }
    catch { setError(true); }
    finally { setBusy(false); }
  }}>
    <div className="section-heading"><h2>Thesis Templates</h2></div>
    <div className="folder-list thesis-template-links" role="group" aria-label="Thesis templates">
      {thesisTemplates.map((template, index) => <span className="folder-choice" key={template.id}>
        {index > 0 && <span className="folder-dot" aria-hidden="true">·</span>}
        <button type="button" className={`folder-link${draft.template === template.id ? ' is-selected' : ''}`}
          aria-pressed={draft.template === template.id} disabled={busy}
          onClick={() => setDraft(value => ({ ...value, template: template.id,
            fields: Array.from({ length: Math.max(value.fields.length, template.fields.length) }, (_, position) => value.fields[position] ?? '') }))}>
          {template.name}
        </button>
      </span>)}
    </div>
    <div className="thesis-report thesis-edit-report" data-template={draft.template}>
      <ReportHeading draft={draft} caption="Draft" source={sourceTitle} title={<input className="thesis-edit-title" aria-label="Report title"
        value={draft.title} placeholder="Report title" maxLength={160} required onChange={event => setDraft({ ...draft, title: event.target.value })} />} />
      <div className="journal-bar thesis-report-actions">
        <button type="submit" className="journal-primary" disabled={busy || !draft.title.trim() || extraFields.some(value => value.trim())}>
          {busy ? 'Saving…' : 'Save Report'}</button>
        <button type="button" onClick={close} disabled={busy}>Cancel</button>
        <button type="button" disabled title="Coming soon">Import Journal Entry</button>
      </div>
      <ReportSections draft={draft} change={setDraft} />
      {extraFields.map((text, index) => {
        const position = layout.fields.length + index;
        return text.trim() && <label className="thesis-extra-field" key={position}>Text from the previous template
          <textarea value={text} rows={3} onChange={event => setDraft(value => ({ ...value,
            fields: value.fields.map((field, fieldIndex) => fieldIndex === position ? event.target.value : field) }))} /></label>;
      })}
      {error && <p role="alert">Could not save the report. Reopen it and try again.</p>}
    </div>
  </form>;
}

function AuditPanel({ events, status, save }: { events: readonly ThesisAudit[]; status: string;
  save?: (decision: ThesisDecision, comment: string) => Promise<boolean> }) {
  const [decision, setDecision] = useState<ThesisDecision>('Approved');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return <section className="thesis-audit" aria-label="Audit history">
    <dl><div><dt>Review status</dt><dd>{status}</dd></div></dl>
    <ol>{[...events].reverse().map(event => <li key={event.id}>
      <strong>{event.action} · {event.actor}</strong> <time dateTime={event.at}>{new Date(event.at).toLocaleString('en')}</time>
      {event.comment && <p>{event.comment}</p>}
    </li>)}</ol>
    {save && <form className="notebook-thesis-editor" onSubmit={async event => {
      event.preventDefault();
      if (busy || !comment.trim()) return;
      setBusy(true);
      try {
        const saved = await save(decision, comment.trim());
        setError(!saved);
        if (saved) setComment('');
      } catch { setError(true); }
      finally { setBusy(false); }
    }}>
      <label>Decision<select value={decision} onChange={event => setDecision(event.target.value as ThesisDecision)}>
        {thesisDecisions.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Audit comment<textarea required value={comment} maxLength={2000} rows={3} onChange={event => setComment(event.target.value)} /></label>
      {error && <p role="alert">Could not save the review.</p>}
      <button type="submit" className="journal-primary" disabled={busy || !comment.trim()}>Record Review</button>
    </form>}
  </section>;
}

function Report({ report, reviews, saveReview, edit, share }: {
  report: Thesis; reviews?: readonly ThesisAudit[]; saveReview?: (decision: ThesisDecision, comment: string) => Promise<boolean>;
  edit?: () => void; share?: ReactNode;
}) {
  const [audit, setAudit] = useState(false);
  const events = reviews ?? report.audit;
  const status = latestThesisDecision(events);
  return <div className="thesis-report" data-template={report.template}>
    <ReportHeading draft={report} caption={`Version ${report.revision}`} title={<h2>{report.title}</h2>}
      source={`${report.source.title} · ${status}`} />
    <div className="journal-bar thesis-report-actions">
      {edit && <button type="button" onClick={edit}>Edit Report</button>}
      <button type="button" className="journal-primary" onClick={() => downloadThesis(report, reviews)}>Download Document</button>
      <button type="button" aria-pressed={audit} onClick={() => setAudit(value => !value)}>Audit</button>
      {share}
    </div>
    {audit ? <AuditPanel events={events} status={status} save={saveReview} /> : <ReportSections draft={report} />}
  </div>;
}

function SharedReport({ report, libraryId, manager }: { report: Thesis; libraryId: string; manager: boolean }) {
  const { data: reviews, error, reload } = useRemoteThesisReviews(libraryId);
  if (!reviews) return error ? <div className="journal-bar"><p role="alert">Could not load the Team report audit.</p>
    <button type="button" onClick={reload}>Retry</button></div>
    : <p className="journal-empty" role="status">Loading report audit…</p>;
  return <Report report={report} reviews={reviews} saveReview={manager ? async (decision, comment) => {
    await saveThesisReview(libraryId, decision, comment);
    reload();
    return true;
  } : undefined} />;
}

function ShareReport({ report, teams, account, reload }: { report: Thesis; teams: Team[]; account: TeamProfile; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const selected = teams.find(team => team.id === target);
  const published = selected?.library.some(item => {
    if (item.ownerId !== account.id || item.content.kind !== 'thesis') return false;
    const shared = parseSharedThesis(item.content.text);
    return shared?.id === report.id && shared.revision === report.revision;
  });
  return open ? <form className="thesis-share" onSubmit={async event => {
    event.preventDefault();
    if (!selected || saving || published) return;
    setSaving(true);
    try {
      const snapshot = { ...report, audit: [auditEvent('@' + account.username, 'Created')] };
      const saved = await sendTeamCommand({ type: 'share', teamId: selected.id, id: crypto.randomUUID(),
        content: { kind: 'thesis', title: report.title, text: JSON.stringify(snapshot) } });
      if (saved) reload();
      setStatus(saved ? 'Shared with the team managers.' : 'Could not share the report.');
    } catch { setStatus('Could not share the report.'); }
    finally { setSaving(false); }
  }}>
    <select aria-label="Team to share with" value={target} onChange={event => { setTarget(event.target.value); setStatus(''); }}>
      <option value="">Choose a team</option>{teams.map(team => <option value={team.id} key={team.id}>{team.name}</option>)}
    </select>
    <button type="submit" disabled={saving || !selected || published}>{published ? 'Version shared' : 'Share Version'}</button>
    <button type="button" onClick={() => setOpen(false)}>Close</button>
    {status && <span role="status">{status}</span>}
  </form> : <button type="button" onClick={() => setOpen(true)}>Share with Team</button>;
}

export default function NotebookTheses({ reports, source, author, account, apply }: {
  reports: readonly Thesis[]; source?: ThesisSource; author: string; account?: TeamProfile; apply: ApplyAction;
}) {
  const [scope, setScope] = useState<'mine' | 'team'>('mine');
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<ThesisDraft | undefined>(() => source && fromNote(source.note));
  const directory = useRemoteDirectory(account?.id);
  const teams = account ? (directory.data?.teams ?? []).filter(team => memberRole(team, account.id)) : [];
  const shared = scope === 'team' ? teams.flatMap(team => team.library.flatMap(item => {
    if (item.content.kind !== 'thesis') return [];
    const report = parseSharedThesis(item.content.text);
    return report ? [{ id: item.id, report, team }] : [];
  })) : [];
  const sorted = [...reports].sort((a, b) => b.audit.at(-1)!.at.localeCompare(a.audit.at(-1)!.at));
  const mine = sorted.find(report => report.id === selected) ?? sorted[0];
  const remote = shared.find(item => item.id === selected) ?? shared[0];

  async function save(draft: ThesisDraft) {
    const previous = source && !selected ? undefined : mine;
    const from = previous?.source ?? (source && { id: source.id, title: source.note.title.trim() || 'Untitled note' });
    if (!from) return false;
    const fieldCount = thesisTemplate(draft.template).fields.length;
    const sectionTitles = Array.from({ length: fieldCount + 1 }, (_, index) => draft.sectionTitles?.[index]?.trim() ?? '');
    const report = { ...draft, fields: draft.fields.slice(0, fieldCount), sectionTitles: sectionTitles.some(Boolean) ? sectionTitles : undefined,
      id: previous?.id ?? crypto.randomUUID(), source: from, revision: (previous?.revision ?? 0) + 1,
      audit: [...(previous?.audit ?? []), auditEvent(author, previous ? 'Updated' : 'Created')] };
    if (!validThesis(report)) return false;
    const saved = await apply({ type: 'update-journal-theses', update: current => {
      if (!previous) return [...current, report];
      if (!current.some(item => item.id === previous.id && item.revision === previous.revision)) return current;
      return current.map(item => item.id === report.id ? { ...report, audit: [...item.audit, report.audit.at(-1)!] } : item);
    } });
    if (saved) { setSelected(report.id); setEditing(undefined); }
    return saved;
  }

  if (editing) return <section className="notebook-theses" aria-label="Thesis editor">
    <ThesisEditor initial={editing} sourceTitle={(source && !selected ? source.note.title.trim() : mine?.source.title) || 'Untitled note'}
      save={save} close={() => setEditing(undefined)} />
  </section>;

  return <section className="notebook-theses" aria-label="Thesis reports">
    <div className="folder-list thesis-scope" role="group" aria-label="Report source">
      {([['mine', 'My Reports'], ['team', 'Team Reports']] as const).map(([key, label], index) => <span className="folder-choice" key={key}>
        {index > 0 && <span className="folder-dot" aria-hidden="true">·</span>}
        <button type="button" className={`folder-link${scope === key ? ' is-selected' : ''}`} aria-pressed={scope === key}
          onClick={() => { setSelected(undefined); setScope(key); }}>{label}</button>
      </span>)}
    </div>
    <div className="thesis-shelf">
      <div className="thesis-report-list" aria-label={scope === 'mine' ? 'My thesis reports' : 'Shared thesis reports'}>
        {scope === 'mine' ? sorted.map(report => <div key={report.id} className="dashboard-row"><button type="button" className="dashboard-link"
          aria-current={report.id === mine?.id ? 'page' : undefined} onClick={() => setSelected(report.id)}>
          <strong>{report.title}</strong><small>{latestThesisDecision(report.audit)}</small></button></div>)
          : shared.map(({ id, report, team }) => <div key={id} className="dashboard-row"><button type="button" className="dashboard-link"
            aria-current={id === remote?.id ? 'page' : undefined} onClick={() => setSelected(id)}>
            <strong>{report.title}</strong><small>{team.name} · Version {report.revision}</small></button></div>)}
      </div>
      {scope === 'mine' ? mine ? <Report key={mine.id} report={mine} edit={() => { setSelected(mine.id); setEditing(mine); }}
        saveReview={(decision, comment) => apply({ type: 'update-journal-theses', update: current => current.some(item => item.id === mine.id && item.revision === mine.revision)
          ? current.map(item => item.id === mine.id ? { ...item, audit: [...item.audit, auditEvent(author, decision, comment)] } : item) : current })}
        share={account && teams.length > 0 && <ShareReport key={mine.revision} report={mine} teams={teams} account={account} reload={directory.reload} />} />
        : <p className="journal-empty">Open a note and choose Create Thesis to generate your first report.</p>
        : remote && account ? <SharedReport key={remote.id} libraryId={remote.id} report={remote.report} manager={memberRole(remote.team, account.id) === 'Manager'} />
          : <p className="journal-empty">{!account ? 'Team reports are available with connected Eagle accounts.' : directory.error
            ? 'Could not load Team reports.' : !directory.data ? 'Loading Team reports…' : 'No thesis reports shared with you.'}</p>}
    </div>
  </section>;
}
