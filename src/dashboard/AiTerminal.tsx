import { terminalResearch } from './terminalResearch.ts';
import { terminalMetricSymbols } from './aiTerminalContext.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetContextMenu } from './AssetContextMenu.tsx';
import type { AssetMenuRequest } from './AssetContextMenu.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { EMPTY_TERMINAL, TERMINAL_INPUT_LIMIT, terminalPrompts, terminalPromptText, terminalComposerTrigger, insertTerminalPrompt } from './aiTerminal.ts';
import type { AiTerminalState, TerminalTurn } from './aiTerminal.ts';
import type { MarketData, UpdateMarket } from './marketData.ts';

const marketStarters = terminalPrompts.slice(0, 3);
const stockStarters = terminalPrompts.slice(3, 5);
const followUpPrompts = terminalPrompts.slice(5, 8);
const promptCategories = ['All', 'My Prompts', ...new Set(terminalPrompts.map(prompt => prompt.category))];

const matchesText = (text: string, query: string) => normalizeSearch(text).includes(normalizeSearch(query.trim()));

function matchingPrompts(prompts: AiTerminalState['prompts'], ticker: string | undefined, query: string) {
  return [...prompts.map(prompt => ({ ...prompt, category: 'My Prompts' })), ...terminalPrompts]
    .filter(prompt => matchesText(prompt.label + ' ' + terminalPromptText(prompt.text, ticker), query));
}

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
  const visible = matchingPrompts(prompts, ticker, query).filter(prompt => category === 'All' || category === prompt.category);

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
  const [metricsSymbol, setMetricsSymbol] = useState<string>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [quickPromptQuery, setQuickPromptQuery] = useState<string>();
  const [promptDraft, setPromptDraft] = useState<{ label: string; text: string }>();
  const [contextFromComposer, setContextFromComposer] = useState(false);
  const [contextMode, setContextMode] = useState<'sources' | 'metrics'>();
  const [contextQuery, setContextQuery] = useState('');
  const [destinations, setDestinations] = useState<{ anchor: HTMLButtonElement; turn: TerminalTurn }>();
  const [destinationQuery, setDestinationQuery] = useState('');
  const [assetMenu, setAssetMenu] = useState<AssetMenuRequest>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const composerSelection = useRef<{ start: number; end: number } | null>(null);
  const contextButton = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft('');
    setAttached([]);
    setMetricsSymbol(undefined);
    setContextMode(undefined);
    setLibraryOpen(false);
    setQuickPromptQuery(undefined);
    setPromptDraft(undefined);
    setStatus('');
    composerSelection.current = null;
  }, [activeId]);

  useEffect(() => {
    const body = transcript.current;
    if (body && !libraryOpen && !promptDraft) body.scrollTop = body.scrollHeight;
  }, [chat, libraryOpen, promptDraft]);

  const ticker = selected ?? undefined;
  const quickPrompts = quickPromptQuery === undefined ? [] : matchingPrompts(prompts, ticker, quickPromptQuery);
  const contextAnchor = contextFromComposer ? composer.current : contextButton.current;
  const contextSymbols = useMemo(() => terminalMetricSymbols(data), [data]);
  const matchingSymbols = contextSymbols.filter(symbol => matchesText(symbol, contextQuery));
  const showMetrics = matchesText('Metrics Data Panels', contextQuery) || (!!contextQuery && matchingSymbols.length > 0);
  const availableLists = data.lists.filter(list => !attached.includes(list.id) && matchesText(list.name, contextQuery));
  const destinationLists = data.lists.filter(list => !list.flag && !list.screen);
  const visibleChats = chats.filter(item => matchesText(item.title, historyQuery));
  const attachedLists = data.lists.filter(list => attached.includes(list.id));
  const suggestions = chat ? followUpPrompts : selected ? [...stockStarters, ...marketStarters.slice(0, 2)] : marketStarters;

  async function send(question = draft) {
    question = question.trim().slice(0, TERMINAL_INPUT_LIMIT);
    if (!question || busy) return;
    setBusy(true);
    let saved = false;
    try {
      const turn = { id: crypto.randomUUID(), question, ...await terminalResearch(data, attached, metricsSymbol, question) };
      saved = await apply({ type: 'update-ai-terminal', command: { kind: 'send', chatId: activeId ?? crypto.randomUUID(), turn } });
    } catch {
      setStatus('Could not load market data. Try again.');
      return;
    } finally { setBusy(false); }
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
      const details = turn.sections?.flatMap(section => [section.title, ...section.rows.map(row => row.label + ': ' + row.value)]) ?? [];
      await clipboard.writeText([...turn.reply, ...details, ...turn.symbols].join('\n'));
      setStatus('Response copied.');
    } catch { setStatus('Could not copy the response.'); }
  }

  function rememberComposerSelection() {
    const input = composer.current;
    composerSelection.current = input ? { start: input.selectionStart, end: input.selectionEnd } : null;
  }

  function focusComposer(caret = composerSelection.current?.start) {
    const input = composer.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (caret !== undefined) input.ownerDocument.defaultView?.requestAnimationFrame(() => input.setSelectionRange(caret, caret));
  }

  function openContext(query = '', fromComposer = false) {
    if (!fromComposer) rememberComposerSelection();
    setContextFromComposer(fromComposer);
    setContextQuery(query);
    setContextMode('sources');
  }

  function openLibrary() {
    if (quickPromptQuery === undefined) rememberComposerSelection();
    setQuickPromptQuery(undefined);
    setPromptDraft(undefined);
    setLibraryOpen(true);
  }

  function attachMetrics(symbol: string) {
    setMetricsSymbol(symbol);
    setContextMode(undefined);
    focusComposer();
  }

  function choosePrompt(text: string) {
    const { start, end } = composerSelection.current ?? { start: draft.length, end: draft.length };
    const next = insertTerminalPrompt(draft, start, end, terminalPromptText(text, ticker));
    setDraft(next.value);
    setLibraryOpen(false);
    setQuickPromptQuery(undefined);
    composerSelection.current = null;
    focusComposer(next.caret);
  }

  return <section className="ai-terminal" aria-label="AI Terminal" onKeyDown={event => {
    if (event.key === 'Escape' && (libraryOpen || promptDraft)) {
      event.stopPropagation();
      setLibraryOpen(false);
      setPromptDraft(undefined);
      focusComposer();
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
      </form> : libraryOpen ? <PromptLibrary prompts={prompts} ticker={selected ?? undefined} onChoose={choosePrompt} onClose={() => { setLibraryOpen(false); focusComposer(); }}
        onCreate={() => setPromptDraft({ label: '', text: '' })} /> : <>
        {chat?.turns.map(turn => <div className="ai-terminal-turn" key={turn.id}>
          <div className="ai-terminal-question">
            {turn.context.length > 0 && <span className="ai-terminal-question-context">
              {turn.context.map((name, index) => <span key={index}>@{name}</span>)}
            </span>}
            {turn.question}
          </div>
          <div className="ai-terminal-reply">
            {turn.reply.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            {turn.sections?.map((section, index) => <section className="ai-terminal-reply-section" key={index}>
              <h4>{section.title}</h4>
              <dl>{section.rows.map((row, rowIndex) => <div key={rowIndex}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>
            </section>)}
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
            {turn.symbols.length > 0 && <button type="button" aria-haspopup="menu"
              title="Add to Watchlist" aria-label="Add symbols to watchlist"
              onClick={event => {
                setDestinationQuery('');
                setDestinations({ anchor: event.currentTarget, turn });
              }}>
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
          <button type="button" className="ai-terminal-browse" onClick={openLibrary}>
            <span aria-hidden="true">✦</span> Browse prompt library
          </button>
        </div>
      </>}
    </div>

    {status && <p className="ai-terminal-status" role="status">{status}</p>}
    <form className="ai-terminal-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      <div className="ai-terminal-context">
        <button ref={contextButton} type="button" aria-haspopup="menu" aria-expanded={!!contextMode} onClick={() => {
          if (contextMode) setContextMode(undefined);
          else openContext();
        }}><span aria-hidden="true">+</span> Add context</button>
        {attachedLists.map(list => <button type="button" className="ai-terminal-context-chip" key={list.id}
          aria-label={'Remove ' + list.name + ' context'} onClick={() => setAttached(ids => ids.filter(id => id !== list.id))}>
          @{list.name}<span aria-hidden="true">×</span>
        </button>)}
        {metricsSymbol && <button type="button" className="ai-terminal-context-chip" aria-label={'Remove Metrics ' + metricsSymbol + ' context'}
          onClick={() => setMetricsSymbol(undefined)}>@Metrics · {metricsSymbol}<span aria-hidden="true">×</span></button>}
      </div>
      <div className="ai-terminal-input">
        <button type="button" title="Prompt Library · / opens quick prompts" aria-label="Prompt Library" aria-pressed={libraryOpen}
          onClick={() => { if (libraryOpen) setLibraryOpen(false); else openLibrary(); }}>✦</button>
        <textarea ref={composer} rows={1} maxLength={TERMINAL_INPUT_LIMIT} value={draft} aria-label="Ask the AI Terminal"
          placeholder={selected ? 'Ask about ' + selected + ' or the markets' : 'Ask about stocks or the markets'}
          onChange={event => {
            const { value, selectionStart } = event.currentTarget;
            const input = event.nativeEvent as InputEvent;
            const shortcut = !input.isComposing && !input.inputType?.startsWith('delete')
              ? terminalComposerTrigger(value, selectionStart) : undefined;
            if (!shortcut) {
              setDraft(value);
              return;
            }
            const { start, end, kind, query } = shortcut;
            setDraft(value.slice(0, start) + value.slice(end));
            composerSelection.current = { start, end: start };
            if (kind === 'prompt') setQuickPromptQuery(query);
            else openContext(query, true);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }} />
        <div className="ai-terminal-input-actions">
          <button type="button" disabled title="Voice input is unavailable" aria-label="Voice input">
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="6" y="2" width="4" height="8" rx="2" /><path d="M4 7v1a4 4 0 0 0 8 0V7M8 12v2" /></svg>
          </button>
          <button type="submit" className="ai-terminal-send" aria-label="Send message" disabled={busy || !draft.trim()}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 7.5 8 3l4.5 4.5M8 3v10" /></svg>
          </button>
        </div>
      </div>
      <div className="ai-terminal-mode">Local Eagle context</div>
    </form>

    {quickPromptQuery !== undefined && composer.current && <ActionMenu anchor={composer.current} preferAbove
      label="Quick prompts" maxHeight={300} onClose={() => setQuickPromptQuery(undefined)}
      pinnedHeader={<div className="picker-header ai-terminal-picker-search ai-terminal-quick-search" onKeyDown={event => {
        if (event.key === 'Enter' && event.target === event.currentTarget.querySelector('input') &&
          quickPrompts.length > 0) {
          event.preventDefault();
          choosePrompt(quickPrompts[0].text);
        }
      }}>
        <SearchField label="Find a quick prompt" placeholder="Search prompts" value={quickPromptQuery} onChange={setQuickPromptQuery} />
      </div>}>
      {quickPrompts.map(prompt => <button type="button" className="ai-terminal-quick-prompt" role="menuitem" tabIndex={-1}
        key={'id' in prompt ? prompt.id : prompt.label} onClick={() => choosePrompt(prompt.text)}>
        <span>{prompt.label}</span><small>{prompt.category}</small>
      </button>)}
      {!quickPrompts.length && <p className="ai-terminal-empty">No prompts found.</p>}
      <hr className="action-menu-divider" />
      <button type="button" role="menuitem" tabIndex={-1} onClick={openLibrary}>✦ Browse prompt library</button>
    </ActionMenu>}
    {contextMode && contextAnchor && <ActionMenu key={contextMode} anchor={contextAnchor} preferAbove
      label={contextMode === 'metrics' ? 'Choose a symbol for Metrics' : 'Add context'} maxHeight={300}
      onClose={() => setContextMode(undefined)} pinnedHeader={<div className="picker-header ai-terminal-picker-search">
        <SearchField label={contextMode === 'metrics' ? 'Search symbols' : 'Search context'}
          placeholder={contextMode === 'metrics' ? 'Search symbols' : 'Search watchlists, screeners, data panels'}
          value={contextQuery} onChange={setContextQuery} />
      </div>}>
      {contextMode === 'metrics' ? <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => openContext('', contextFromComposer)}>‹ Back to context</button>
        <div className="ai-terminal-category">Metrics</div>
        {matchingSymbols.map(symbol => <button type="button" className="ai-terminal-context-option" role="menuitem" tabIndex={-1}
          key={symbol} onClick={() => attachMetrics(symbol)}>
          <span>{symbol}</span>{symbol === selected && <small>Active</small>}
        </button>)}
        {!matchingSymbols.length && <p className="ai-terminal-empty">No symbols found.</p>}
      </> : <>
        {[false, true].map(screen => {
          const lists = availableLists.filter(list => !!list.screen === screen);
          const title = screen ? 'Screeners' : 'Watchlists';
          return lists.length > 0 && <div key={title} role="group" aria-label={title}>
            <div className="ai-terminal-category">{title}</div>
            {lists.map(list => <button type="button" className="ai-terminal-context-option" role="menuitem" tabIndex={-1} key={list.id}
              onClick={() => {
                setAttached(ids => [...ids, list.id]);
                setContextMode(undefined);
                focusComposer();
              }}>
              <span>{list.name}</span><small>{screen ? 'Screener' : 'Watchlist'}</small>
            </button>)}
          </div>;
        })}
        {showMetrics && contextSymbols.length > 0 && <div role="group" aria-label="Data panels">
          <div className="ai-terminal-category">Data panels</div>
          <button type="button" className="ai-terminal-context-option" role="menuitem" tabIndex={-1} onClick={() => {
            if (!matchingSymbols.length) setContextQuery('');
            setContextMode('metrics');
          }}><span>Metrics</span><small>Choose symbol ›</small></button>
        </div>}
        {!availableLists.length && !(showMetrics && contextSymbols.length > 0) && <p className="ai-terminal-empty">No matching context.</p>}
      </>}
    </ActionMenu>}
    {destinations && <ActionMenu anchor={destinations.anchor} alignEnd label="Add symbols to watchlist" maxHeight={280}
      onClose={() => setDestinations(undefined)} pinnedHeader={<div className="picker-header ai-terminal-picker-search">
        <SearchField label="Find a watchlist" placeholder="Search watchlists" value={destinationQuery} onChange={setDestinationQuery} />
      </div>}>
      {destinationLists.filter(list => matchesText(list.name, destinationQuery)).map(list =>
        <button type="button" role="menuitem" tabIndex={-1} key={list.id} onClick={async () => {
          const saved = await update(current => {
            const target = current.lists.find(item => item.id === list.id && !item.flag && !item.screen);
            if (!target) return current;
            const symbols = [...new Set([...target.symbols, ...destinations.turn.symbols])];
            return { ...current, lists: current.lists.map(item => item === target ? { ...item, symbols } : item) };
          });
          setStatus(saved ? 'Symbols added to ' + list.name + '.' : 'Could not add symbols.');
          setDestinations(undefined);
        }}>{list.name}</button>)}
      <button type="button" role="menuitem" tabIndex={-1} disabled={!destinationQuery.trim()} onClick={async () => {
        const name = destinationQuery.trim().slice(0, 80);
        if (!name) return;
        const id = crypto.randomUUID();
        const saved = await update(current => {
          if (current.lists.some(list => normalizeSearch(list.name) === normalizeSearch(name))) return current;
          const folderId = current.folders.some(folder => folder.id === 'my-watchlists') ? 'my-watchlists' : null;
          return { ...current, lists: [...current.lists, { id, name, folderId, symbols: destinations.turn.symbols }] };
        });
        setStatus(saved ? 'Created ' + name + '.' : 'Could not create the watchlist.');
        if (saved) setDestinations(undefined);
      }}>+ Create watchlist{destinationQuery.trim() && ' “' + destinationQuery.trim().slice(0, 80) + '”'}</button>
    </ActionMenu>}
    {assetMenu && <AssetContextMenu key={assetMenu.id} request={assetMenu} data={data} editableSource={false} update={update} apply={apply}
      variant="movers" selectSymbol={selectSymbol} onClose={() => setAssetMenu(undefined)} />}
  </section>;
}
