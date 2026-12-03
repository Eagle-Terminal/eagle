import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { SUPPORT_MESSAGE_LENGTH, supportChannels } from './supportHistory.ts';
import type { SupportChannel, SupportHistory, SupportMessage } from './supportHistory.ts';
import type { ApplyAction } from './useWorkspace.ts';

const plans = [
  { name: 'Stone', price: 'Free', details: 'Freemium access with limited features.' },
  { name: 'Silver', price: '$10/month', details: 'Pay monthly or choose $60/year and save 50%.' },
  { name: 'Gold', price: '$150/month', details: 'Full Eagle access, AI tools, 24/7 support, and custom features built into Eagle on request.' },
] as const;

export const currentPlan = plans[0].name;

export function SubscriptionSettings() {
  return <div className="settings-content subscription-settings">
    <h1>Subscription</h1>
    <div className="subscription-plans">
      {plans.map(plan => <fieldset className="settings-card" key={plan.name}>
        <legend>{plan.name}</legend>
        <strong className="subscription-price">{plan.price}</strong>
        <p>{plan.details}</p>
        {plan.name === currentPlan && <span className="current-plan-label">Current plan</span>}
      </fieldset>)}
    </div>
    <p className="account-status">Plan purchases are unavailable in this preview.</p>
  </div>;
}

export function ReferralSettings() {
  return <div className="settings-content">
    <h1>Tell a friend</h1>
    <fieldset className="settings-card">
      <legend>Referral rewards</legend>
      <p>Earn 20% of what each friend you refer pays in their third, fourth, and fifth paid months.</p>
      <p>Personal referral links and payouts are unavailable in this preview.</p>
    </fieldset>
  </div>;
}

export function HelpCenter({ startTour, history, apply }: {
  startTour: () => void; history?: SupportHistory; apply: ApplyAction;
}) {
  return <div className="settings-content">
    <h1>Help center</h1>
    <fieldset className="settings-card">
      <legend>Dashboard tour</legend>
      <button className="settings-button" type="button" onClick={startTour}>Restart dashboard tour</button>
    </fieldset>
    <p className="account-status">Messages stay in this browser while support is being set up.</p>
    <SupportConversation channel="ai" messages={history?.ai ?? []} apply={apply} />
    <SupportConversation channel="human" messages={history?.human ?? []} apply={apply} />
  </div>;
}

const supportMessageTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

function SupportConversation({ channel, messages, apply }: {
  channel: SupportChannel; messages: SupportMessage[]; apply: ApplyAction;
}) {
  const name = supportChannels[channel];
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const log = useRef<HTMLOListElement>(null);

  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length]);

  return <fieldset className="settings-card support-conversation">
    <legend>{name}</legend>
    <p className="account-status">{channel === 'ai' ? 'Instant answers once connected.' : 'Target response time of up to 3 hours once connected.'}</p>
    {messages.length > 0 && <ol ref={log} role="log" className="support-history" aria-label={name + ' history'}>
      {messages.map(({ id, text, createdAt }) => <li key={id}>
        <p>{text}</p>
        <time dateTime={new Date(createdAt).toISOString()}>{supportMessageTime.format(createdAt)}</time>
      </li>)}
    </ol>}
    <form onSubmit={async event => {
      event.preventDefault();
      const text = draft.trim();
      if (!text || sending) return;
      setSending(true);
      const saved = await apply({ type: 'add-support-message', channel, message: { id: crypto.randomUUID(), text, createdAt: Date.now() } });
      setSending(false);
      setFailed(!saved);
      if (saved) setDraft('');
    }}>
      <textarea aria-label={'Message for ' + name} placeholder="Write a message" rows={2} maxLength={SUPPORT_MESSAGE_LENGTH}
        value={draft} disabled={sending} onChange={event => { setDraft(event.target.value); setFailed(false); }} />
      <button type="submit" className="settings-button" disabled={sending || !draft.trim()}>Send</button>
      {failed && <p role="alert">The message could not be saved.</p>}
    </form>
  </fieldset>;
}

export function AccountDialog({ title, children, onCancel }: { title: string; children: ReactNode; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (typeof dialog.close === 'function') dialog.close();
    };
  }, []);
  return <dialog ref={ref} className="account-dialog" aria-label={title} aria-modal="true" onCancel={event => {
    event.preventDefault();
    onCancel();
  }}>
    <h2>{title}</h2>
    {children}
  </dialog>;
}

const tourSteps = [
  ['Pages and dashboards', 'Open the Eagle menu to browse folders and dashboards. Pin a dashboard for quick access in the top bar.'],
  ['Build your workspace', 'Open Apps to add panels to a dashboard. Drag a panel by its header and resize it from its edges.'],
  ['Explore Markets', 'Select a ticker in Watchlist to bring that asset into Chart, Metrics, and Notes.'],
] as const;

export function DashboardTour({ onClose, openMarkets }: { onClose: () => void; openMarkets: () => void }) {
  const [step, setStep] = useState(0);
  const [title, description] = tourSteps[step];
  const last = step === tourSteps.length - 1;
  return <AccountDialog title="Dashboard tour" onCancel={onClose}>
    <div aria-live="polite">
      <p className="account-status">Step {step + 1} of {tourSteps.length}</p>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
    <div className="account-actions">
      <button type="button" className="settings-button" onClick={onClose}>Close</button>
      {step > 0 && <button type="button" className="settings-button" onClick={() => setStep(step - 1)}>Back</button>}
      <button type="button" className="settings-button account-primary" onClick={last ? openMarkets : () => setStep(step + 1)}>
        {last ? 'Open Markets' : 'Next'}
      </button>
    </div>
  </AccountDialog>;
}
