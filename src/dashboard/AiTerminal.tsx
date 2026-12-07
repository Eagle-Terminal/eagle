import { useEffect, useRef, useState } from 'react';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import type { AssetMenuRequest } from './AssetContextMenu.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { EMPTY_TERMINAL, TERMINAL_INPUT_LIMIT, terminalPrompts, terminalPromptText } from './aiTerminal.ts';
import type { AiTerminalState, TerminalTurn } from './aiTerminal.ts';
import { terminalDemoReply } from './aiTerminalPreview.ts';
import type { MarketData, UpdateMarket } from './marketData.ts';

const marketStarters = terminalPrompts.slice(0, 3);
const stockStarters = terminalPrompts.slice(3, 5);
const followUpPrompts = terminalPrompts.slice(5, 8);
const promptCategories = ['All', 'My Prompts', ...new Set(terminalPrompts.map(prompt => prompt.category))];

const matchesText = (text: string, query: string) => normalizeSearch(text).includes(normalizeSearch(query.trim()));

export function AiTerminalNewChat({ apply }: { apply: ApplyAction }) {
  return <button type="button" className="market-compact-button ai-terminal-new" onClick={() =>
    void apply({ type: 'update-ai-terminal', command: { kind: 'open', chatId: crypto.randomUUID() } })}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 3H3v10h10V9M7 9l1-3 4-4 2 2-4 4-3 1Z" /></svg>
    New Chat
  </button>;
}

function PromptLibrary({ prompts, ticker, onChoose, onClose, onCreate }: {
  prompts: AiTerminalState['prompts']; ticker?: string; onChoose: (text: string) => void; onClose: () => void; onCreate: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { search.current?.focus(); }, []);
  const library = [...prompts.map(prompt => ({ ...prompt, category: 'My Prompts' })), ...terminalPrompts];
  const visible = library.filter(prompt => matchesText(prompt.label + ' ' + terminalPromptText(prompt.text, ticker), query) &&
    (category === 'All' || category === prompt.category));

  return <section className="ai-terminal-library" aria-label="Prompt library" onKeyDown={event => {
    if (event.key === 'Enter' && event.target === search.current && visible.length > 0) {
      event.preventDefault();
      onChoose(visible[0].text);
    }
  }}>
    <div className="ai-terminal-library-tools">
      <div className="ai-terminal-library-head">
        <strong><span aria-hidden="true">✦</span> Prompt Library</strong>
        <button type="button" onClick={onCreate}>Create Prompt</button>
        <button type="button" aria-label="Close prompt library" onClick={onClose}>×</button>
      </div>
      <SearchField inputRef={search} label="Search prompts" placeholder="Search prompts" value={query} onChange={setQuery} />
      <div className="ai-terminal-categories" aria-label="Prompt categories">
        {promptCategories.map(item => <button key={item} type="button" aria-pressed={category === item}
          onClick={() => setCategory(item)}>{item}</button>)}
      </div>
    </div>
    <div className="ai-terminal-library-results">
      {promptCategories.slice(1).map(group => {
        const entries = visible.filter(prompt => prompt.category === group);
        return entries.length > 0 && <div key={group}>
          <div className="ai-terminal-category">{group}</div>
          {entries.map(prompt => <button key={'id' in prompt ? prompt.id : prompt.label} type="button" onClick={() => onChoose(prompt.text)}>
            <span aria-hidden="true">✦</span>
            <span className="ai-terminal-prompt-label"><strong>{prompt.label}</strong><small>{terminalPromptText(prompt.text, ticker)}</small></span>
            <span aria-hidden="true">↗</span>
          </button>)}
        </div>;
      })}
      {!visible.length && <p className="ai-terminal-empty">No prompts found.</p>}
    </div>
  </section>;
}

export function AiTerminal({ data, state = EMPTY_TERMINAL, selected, selectSymbol, apply, update }: {
  data: MarketData;
  state?: AiTerminalState;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  apply: ApplyAction;
  update: UpdateMarket;
}) {
  const { activeId, chats, prompts } = state;
  const chat = chats.find(item => item.id === activeId);
  const [draft, setDraft] = useState('');
  const [attached, setAttached] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [promptDraft, setPromptDraft] = useState<{ label: string; text: string }>();
  const [contextOpen, setContextOpen] = useState(false);
  const [contextQuery, setContextQuery] = useState('');
  const [destinations, setDestinations] = useState<{ anchor: HTMLButtonElement; turn: TerminalTurn }>();
  const [assetMenu, setAssetMenu] = useState<AssetMenuRequest>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const contextButton = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft('');
    setAttached([]);
    setLibraryOpen(false);
    setPromptDraft(undefined);
    setStatus('');
  }, [activeId]);

  useEffect(() => {
    const body = transcript.current;
    if (body && !libraryOpen && !promptDraft) body.scrollTop = body.scrollHeight;
  }, [chat, libraryOpen, promptDraft]);

  const availableLists = data.lists.filter(list => !attached.includes(list.id) && matchesText(list.name, contextQuery));
  const destinationLists = data.lists.filter(list => !list.flag && !list.screen);
  const visibleChats = chats.filter(item => matchesText(item.title, historyQuery));
  const attachedLists = data.lists.filter(list => attached.includes(list.id));
  const suggestions = chat ? followUpPrompts : selected ? [...stockStarters, ...marketStarters.slice(0, 2)] : marketStarters;

  async function send(question = draft) {
    question = question.trim().slice(0, TERMINAL_INPUT_LIMIT);
    if (!question || busy) return;
    const turn = { id: crypto.randomUUID(), question, ...terminalDemoReply(data, attached) };
    setBusy(true);
    const saved = await apply({ type: 'update-ai-terminal', command: { kind: 'send', chatId: activeId ?? crypto.randomUUID(), turn } });
    setBusy(false);
    if (saved) {
      setDraft('');
      setLibraryOpen(false);
      setPromptDraft(undefined);
      setStatus('');
      composer.current?.focus();
    } else setStatus('Could not save this message.');
  }

  async function copyReply(turn: TerminalTurn, button: HTMLButtonElement) {
    try {
      const clipboard = button.ownerDocument.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('Clipboard unavailable');
      await clipboard.writeText([...turn.reply, ...turn.symbols].join('\n'));
      setStatus('Response copied.');
    } catch { setStatus('Could not copy the response.'); }
  }

  function openContext(query = '') {
    setContextQuery(query);
    setContextOpen(true);
  }

  function choosePrompt(text: string) {
    setDraft(terminalPromptText(text, selected ?? undefined).slice(0, TERMINAL_INPUT_LIMIT));
    setLibraryOpen(false);
    composer.current?.focus();
  }

  return <section className="ai-terminal" aria-label="AI Terminal" onKeyDown={event => {
    if (event.key === 'Escape' && (libraryOpen || promptDraft)) {
      event.stopPropagation();
      setLibraryOpen(false);
      setPromptDraft(undefined);
      composer.current?.focus();
    }
  }}>
    <div className="ai-terminal-history">
      <button type="button" className="ai-terminal-history-toggle" aria-expanded={historyOpen}
        onClick={() => { setHistoryOpen(!historyOpen); setHistoryQuery(''); }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M8 5v3l2 1" /></svg>
        Chat history<span>{chats.length} <span aria-hidden="true">{historyOpen ? '▴' : '▾'}</span></span>
      </button>
      {historyOpen && <div className="ai-terminal-history-results">
        <SearchField label="Search chats" placeholder="Search chats" value={historyQuery} onChange={setHistoryQuery} />
        {visibleChats.map(item =>
          <button type="button" key={item.id} aria-current={item.id === activeId ? 'true' : undefined} onClick={() => {
            void apply({ type: 'update-ai-terminal', command: { kind: 'open', chatId: item.id } });
            setHistoryOpen(false);
          }}>{item.title}</button>)}
        {!visibleChats.length && <p className="ai-terminal-empty">No chats found.</p>}
      </div>}
    </div>

    <div className="ai-terminal-transcript" data-view={promptDraft ? 'create' : libraryOpen ? 'library' : chat ? 'chat' : 'welcome'} ref={transcript}>
      {promptDraft ? <form className="ai-terminal-prompt-form" onSubmit={async event => {
        event.preventDefault();
        const label = promptDraft.label.trim();
        const text = promptDraft.text.trim() || label;
        if (label && await apply({ type: 'update-ai-terminal', command: {
          kind: 'save-prompt', prompt: { id: crypto.randomUUID(), label, text },
        } })) {
          setPromptDraft(undefined);
          setLibraryOpen(true);
        }
      }}>
        <strong>Create Prompt</strong>
        <label>Name<input value={promptDraft.label} required maxLength={80}
          onChange={event => setPromptDraft({ ...promptDraft, label: event.target.value })} /></label>
        <label>Instructions<textarea value={promptDraft.text} rows={3} maxLength={TERMINAL_INPUT_LIMIT}
          onChange={event => setPromptDraft({ ...promptDraft, text: event.target.value })} /></label>
        <div><button type="button" onClick={() => setPromptDraft(undefined)}>Cancel</button><button type="submit">Save Prompt</button></div>
      </form> : libraryOpen ? <PromptLibrary prompts={prompts} ticker={selected ?? undefined} onChoose={choosePrompt} onClose={() => { setLibraryOpen(false); composer.current?.focus(); }}
        onCreate={() => setPromptDraft({ label: '', text: '' })} /> : <>
        {chat?.turns.map(turn => <div className="ai-terminal-turn" key={turn.id}>
          <div className="ai-terminal-question">
            {turn.context.length > 0 && <span className="ai-terminal-question-context">{turn.context.map(name => '@' + name).join(' · ')}</span>}
            {turn.question}
          </div>
          <div className="ai-terminal-reply">
            {turn.reply.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            {turn.symbols.length > 0 && <div className="ai-terminal-symbols">
              {turn.symbols.slice(0, 24).map(symbol => <button type="button" key={symbol} title={'Open ' + symbol}
                onClick={() => selectSymbol(symbol)}
                {...contextMenuHandlers(anchor => setAssetMenu({ id: turn.id + ':' + symbol, symbol, ...anchor }))}>{symbol}</button>)}
              {turn.symbols.length > 24 && <span>+{turn.symbols.length - 24} more</span>}
            </div>}
          </div>
          <div className="ai-terminal-reply-actions">
            <button type="button" aria-label="Copy response" title="Copy response" onClick={event => void copyReply(turn, event.currentTarget)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1" /><path d="M3 10V3h7" /></svg>
            </button>
            <button type="button" aria-label="Save as Prompt" title="Save as Prompt"
              onClick={() => setPromptDraft({ label: turn.question.slice(0, 80), text: turn.question })}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 13V3h8v10l-4-3-4 3Z" /></svg>
            </button>
            {turn.symbols.length > 0 && destinationLists.length > 0 && <button type="button" aria-haspopup="menu"
              title="Add to Watchlist" aria-label="Add symbols to watchlist"
              onClick={event => setDestinations({ anchor: event.currentTarget, turn })}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
            </button>}
          </div>
        </div>)}
        <div className="ai-terminal-suggestions" data-welcome={!chat || undefined}>
          {!chat && <span className="ai-terminal-welcome-icon" aria-hidden="true">✦</span>}
          <h3>{chat ? 'Suggested follow-ups' : selected ? 'Ask about ' + selected : 'Ask about stocks or the markets'}</h3>
          {suggestions.map(prompt => {
            const question = terminalPromptText(prompt.text, selected ?? undefined);
            return <button type="button" key={prompt.label} disabled={busy} onClick={() => void send(question)}>
              {question}<span aria-hidden="true">↗</span>
            </button>;
          })}
          <button type="button" className="ai-terminal-browse" onClick={() => setLibraryOpen(true)}>
            <span aria-hidden="true">✦</span> Browse prompt library
          </button>
        </div>
      </>}
    </div>

    {status && <p className="ai-terminal-status" role="status">{status}</p>}
    <form className="ai-terminal-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      <div className="ai-terminal-context">
        <button ref={contextButton} type="button" aria-haspopup="menu" aria-expanded={contextOpen} onClick={() => {
          if (contextOpen) setContextOpen(false);
          else openContext();
        }}><span aria-hidden="true">+</span> Add context</button>
        {attachedLists.map(list => <button type="button" className="ai-terminal-context-chip" key={list.id}
          aria-label={'Remove ' + list.name + ' context'} onClick={() => setAttached(ids => ids.filter(id => id !== list.id))}>
          @{list.name}<span aria-hidden="true">×</span>
        </button>)}
      </div>
      <div className="ai-terminal-input">
        <button type="button" title="Prompt Library (/)" aria-label="Prompt Library" aria-pressed={libraryOpen}
          onClick={() => { setPromptDraft(undefined); setLibraryOpen(value => !value); }}>✦</button>
        <textarea ref={composer} rows={1} maxLength={TERMINAL_INPUT_LIMIT} value={draft} aria-label="Ask the AI Terminal"
          placeholder={selected ? 'Ask about ' + selected + ' or the markets' : 'Ask about stocks or the markets'}
          onChange={event => {
            const value = event.target.value;
            const mention = value.match(/(?:^|\s)@([^\s@]*)$/);
            if (value === '/') { setLibraryOpen(true); return; }
            if (mention) {
              setDraft(value.slice(0, -mention[0].length) + (mention[0].startsWith('@') ? '' : ' '));
              openContext(mention[1]);
            } else setDraft(value);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }} />
        <div className="ai-terminal-input-actions">
          <button type="button" disabled title="Voice input is unavailable in demo mode" aria-label="Voice input">
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="6" y="2" width="4" height="8" rx="2" /><path d="M4 7v1a4 4 0 0 0 8 0V7M8 12v2" /></svg>
          </button>
          <button type="submit" className="ai-terminal-send" aria-label="Send message" disabled={busy || !draft.trim()}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 7.5 8 3l4.5 4.5M8 3v10" /></svg>
          </button>
        </div>
      </div>
      <div className="ai-terminal-mode">Demo mode · Uses local Eagle context</div>
    </form>

    {contextOpen && contextButton.current && <ActionMenu anchor={contextButton.current} label="Add context" maxHeight={280}
      onClose={() => setContextOpen(false)} pinnedHeader={<div className="picker-header">
        <SearchField label="Search watchlists and screeners" placeholder="Search watchlists, screeners" value={contextQuery} onChange={setContextQuery} />
      </div>}>
      {[false, true].map(screen => {
        const lists = availableLists.filter(list => !!list.screen === screen);
        return lists.length > 0 && <div key={String(screen)} role="group" aria-label={screen ? 'Screeners' : 'Watchlists'}>
          <div className="ai-terminal-category">{screen ? 'Screeners' : 'Watchlists'}</div>
          {lists.map(list => <button type="button" role="menuitem" tabIndex={-1} key={list.id} onClick={() => {
            setAttached(ids => [...ids, list.id]);
            setContextOpen(false);
            composer.current?.focus();
          }}>{list.name}</button>)}
        </div>;
      })}
      {!availableLists.length && <p className="ai-terminal-empty">No matching lists.</p>}
    </ActionMenu>}
    {destinations && <ActionMenu anchor={destinations.anchor} alignEnd label="Add symbols to watchlist" onClose={() => setDestinations(undefined)}>
      {destinationLists.map(list => <button type="button" role="menuitem" tabIndex={-1} key={list.id} onClick={async () => {
        const saved = await update(current => ({ ...current, lists: current.lists.map(item => item.id === list.id && !item.flag && !item.screen
          ? { ...item, symbols: [...new Set([...item.symbols, ...destinations.turn.symbols])] } : item) }));
        setStatus(saved ? 'Symbols added to ' + list.name + '.' : 'Could not add symbols.');
        setDestinations(undefined);
      }}>{list.name}</button>)}
    </ActionMenu>}
    {assetMenu && <AssetContextMenu key={assetMenu.id} request={assetMenu} data={data} editableSource={false} update={update} apply={apply}
      variant="movers" selectSymbol={selectSymbol} onClose={() => setAssetMenu(undefined)} />}
  </section>;
}
