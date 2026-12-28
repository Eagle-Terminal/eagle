import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getJournalShares, publishJournalShare, revokeJournalShare } from '../accounts/teamService.ts';
import type { LocatedDashboard } from '../workspace.ts';
import { isJournalShareApp, journalShareFields, journalShareSnapshot, sharedJournalUrl, validJournalShare, validShareId } from './journalShare.ts';
import type { JournalShareField, JournalShareSources, JournalShareSummary } from './journalShare.ts';

const fields = Object.keys(journalShareFields) as JournalShareField[];

export function JournalCollaborators({ team, dashboards, journal }: {
  team: string; dashboards: readonly LocatedDashboard[]; journal: JournalShareSources;
}) {
  const [shares, setShares] = useState<JournalShareSummary[]>();
  const [editor, setEditor] = useState<{ id: string | null; name: string }>();
  const [dashboardId, setDashboardId] = useState('');
  const [included, setIncluded] = useState<JournalShareField[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<string>();
  const [revision, setRevision] = useState(0);
  const choices = dashboards.filter(item => item.panels?.some(panel => !panel.wing && isJournalShareApp(panel.kind)));
  const selected = choices.find(item => item.id === dashboardId);

  useEffect(() => {
    const request = new AbortController();
    void getJournalShares(team, request.signal).then(result => {
      if (!request.signal.aborted) setShares(result);
    }).catch(() => {
      if (!request.signal.aborted) setError('Could not load client dashboards.');
    });
    return () => request.abort();
  }, [team, revision]);

  function edit(share?: JournalShareSummary) {
    // A replacement manager must explicitly choose their own layout and data.
    setDashboardId(share?.disabled ? '' : choices.find(item => item.id === share?.source)?.id ?? choices[0]?.id ?? '');
    setIncluded(share?.disabled ? [] : share?.fields ?? []);
    setError('');
    setEditor({ id: share?.id ?? null, name: share?.name ?? '' });
  }

  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!selected || !editor || pending) return;
    const snapshot = journalShareSnapshot(editor.name, selected, journal, new Set(included));
    if (!validJournalShare(snapshot) || new TextEncoder().encode(JSON.stringify(snapshot)).length > 980_000) {
      setError('This dashboard is too large to share. Select fewer data groups.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const id = await publishJournalShare(team, editor.id, selected.id, snapshot);
      if (!id || !validShareId(id)) throw Error('Share unavailable');
      setEditor(undefined);
      setShares(current => [...(current ?? []).filter(item => item.id !== id && item.id !== editor.id), { id, name: snapshot.name, source: selected.id, fields: included }]
        .sort((a, b) => a.name.localeCompare(b.name)));
    } catch {
      setError('Could not publish the client dashboard.');
    } finally { setPending(false); }
  }

  async function revoke(id: string) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      if (!await revokeJournalShare(team, id)) throw Error('Share unavailable');
      setShares(current => current?.filter(item => item.id !== id));
      if (editor?.id === id) setEditor(undefined);
    } catch {
      setError('Could not revoke the client link.');
    } finally { setPending(false); }
  }

  return <section className="team-scroll" aria-label="Collaborators">
    <div className="team-row">
      <button type="button" className="team-primary" disabled={pending || !shares || !choices.length} onClick={() => edit()}>New client dashboard</button>
      {copied && <span role="status">Link copied</span>}
    </div>
    {!choices.length && <p className="team-empty">Add a Journal app to a dashboard to use it as a layout.</p>}
    {error && <p className="team-error" role="alert">{error}</p>}
    {!shares && (error ? <button type="button" onClick={() => { setError(''); setRevision(value => value + 1); }}>Retry</button> :
      <p className="team-empty" role="status">Loading client dashboards…</p>)}
    {editor && <form className="team-form team-client-form" aria-label="Publish client dashboard" onSubmit={event => void publish(event)}>
      <label>Dashboard name<input value={editor.name} maxLength={80} required
        onChange={event => setEditor({ ...editor, name: event.currentTarget.value })} /></label>
      <label>Journal layout<select value={dashboardId} onChange={event => setDashboardId(event.currentTarget.value)}>
        {!dashboardId && <option value="" disabled>Choose a layout</option>}
        {choices.map(item => <option key={item.id} value={item.id}>{item.folderName ? item.folderName + ' · ' : ''}{item.name}</option>)}
      </select></label>
      <fieldset>
        <legend>Journal data to share</legend>
        {fields.map(field => <label key={field}><input type="checkbox" checked={included.includes(field)}
          onChange={event => {
            const checked = event.currentTarget.checked;
            setIncluded(current => checked ? [...current, field] : current.filter(item => item !== field));
          }} />
          {journalShareFields[field]}</label>)}
      </fieldset>
      <small>Anyone with the link can view the saved copy until you revoke it. Publish again to refresh the data.</small>
      <div className="team-row">
        <button type="submit" className="team-primary" disabled={pending || !editor.name.trim() || !selected}>{editor.id ? 'Publish update' : 'Create link'}</button>
        <button type="button" disabled={pending} onClick={() => setEditor(undefined)}>Cancel</button>
      </div>
    </form>}
    {shares?.length === 0 && !editor && <p className="team-empty">No client dashboards yet.</p>}
    {shares?.map(share => <div key={share.id} className="team-library-item">
      <strong>{share.name}</strong>
      {share.disabled ? <small>Link disabled. Republish to create a new link.</small> :
        <input aria-label={share.name + ' link'} value={sharedJournalUrl(share.id)} readOnly onFocus={event => event.currentTarget.select()} />}
      <div className="team-row">
        {!share.disabled && <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(sharedJournalUrl(share.id)); setCopied(share.id); }
          catch { setError('Select the link and copy it manually.'); }
        }}>Copy link</button>}
        {!share.disabled && <a href={sharedJournalUrl(share.id)} target="_blank" rel="noopener noreferrer">Open</a>}
        <button type="button" disabled={pending} onClick={() => edit(share)}>{share.disabled ? 'Republish' : 'Update'}</button>
        <button type="button" disabled={pending} onClick={() => void revoke(share.id)}>Revoke link</button>
      </div>
    </div>)}
  </section>;
}
