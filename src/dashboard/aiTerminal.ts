export const TERMINAL_INPUT_LIMIT = 4000;

export type TerminalSection = { title: string; rows: { label: string; value: string }[] };

export type TerminalTurn = {
  id: string;
  question: string;
  reply: string[];
  symbols: string[];
  context: string[];
  sections?: TerminalSection[];
};
export type TerminalChat = { id: string; title: string; turns: TerminalTurn[] };
export type SavedTerminalPrompt = { id: string; label: string; text: string };
export type AiTerminalState = { activeId?: string; chats: TerminalChat[]; prompts: SavedTerminalPrompt[] };
export type TerminalCommand =
  | { kind: 'open'; chatId: string }
  | { kind: 'send'; chatId: string; turn: TerminalTurn }
  | { kind: 'save-prompt'; prompt: SavedTerminalPrompt };

export const EMPTY_TERMINAL: AiTerminalState = { chats: [], prompts: [] };

const textWithin = (value: unknown, length: number) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= length;
const validId = (id: unknown) => textWithin(id, 100);

function validSection(section: TerminalSection) {
  return !!section && textWithin(section.title, 100) &&
    Array.isArray(section.rows) && section.rows.length > 0 && section.rows.every(row =>
      row && textWithin(row.label, 150) && textWithin(row.value, TERMINAL_INPUT_LIMIT));
}

function validTurn(turn: TerminalTurn) {
  return !!turn && validId(turn.id) && textWithin(turn.question, TERMINAL_INPUT_LIMIT) &&
    Array.isArray(turn.reply) && turn.reply.length > 0 && turn.reply.every(item => textWithin(item, TERMINAL_INPUT_LIMIT)) &&
    Array.isArray(turn.symbols) && turn.symbols.every(symbol => typeof symbol === 'string' && /^[A-Z0-9.-]{1,12}$/.test(symbol)) &&
    Array.isArray(turn.context) && turn.context.every(item => textWithin(item, 100)) &&
    (turn.sections === undefined || Array.isArray(turn.sections) && turn.sections.every(validSection));
}

function validPrompt(prompt: SavedTerminalPrompt) {
  return !!prompt && validId(prompt.id) && textWithin(prompt.label, 80) && textWithin(prompt.text, TERMINAL_INPUT_LIMIT);
}

function distinctIds(items: { id: string }[]) {
  return new Set(items.map(item => item.id)).size === items.length;
}

export function validAiTerminal(state: AiTerminalState) {
  return !!state && (state.activeId === undefined || validId(state.activeId)) &&
    Array.isArray(state.chats) && state.chats.every(chat => chat && validId(chat.id) && textWithin(chat.title, 64) &&
      Array.isArray(chat.turns) && chat.turns.length > 0 && chat.turns.every(validTurn) && distinctIds(chat.turns)) &&
    distinctIds(state.chats) && Array.isArray(state.prompts) && state.prompts.every(validPrompt) && distinctIds(state.prompts);
}

export function terminalReducer(state: AiTerminalState, command: TerminalCommand): AiTerminalState {
  switch (command.kind) {
    case 'open':
      return validId(command.chatId) && state.activeId !== command.chatId ? { ...state, activeId: command.chatId } : state;
    case 'save-prompt':
      return validPrompt(command.prompt) && !state.prompts.some(prompt => prompt.id === command.prompt.id)
        ? { ...state, prompts: [command.prompt, ...state.prompts] } : state;
    case 'send': {
      const { chatId, turn } = command;
      if (!validId(chatId) || !validTurn(turn)) return state;
      const chat = state.chats.find(item => item.id === chatId);
      if (chat?.turns.some(item => item.id === turn.id)) return state;
      const title = chat?.title ?? turn.question.replace(/\s+/g, ' ').trim().slice(0, 64);
      const next = { id: chatId, title, turns: [...(chat?.turns ?? []), turn] };
      return { ...state, activeId: chatId, chats: [next, ...state.chats.filter(item => item.id !== chatId)] };
    }
  }
}

export function terminalPromptText(prompt: string, ticker?: string) {
  return prompt.replaceAll('{TICKER}', ticker ?? 'the selected stock');
}

export const terminalPrompts = [
  { label: 'Market overview', category: 'Market Analysis', text: 'Summarize the main drivers of the market session.' },
  { label: 'Sector leadership', category: 'Market Analysis', text: 'Which sectors are leading and which are lagging?' },
  { label: 'Leading themes', category: 'Theme Analysis', text: 'What themes are represented in the watchlists I attached?' },
  { label: 'Company overview', category: 'Stock Analysis', text: 'What does {TICKER} do and how is it classified?' },
  { label: 'Latest earnings', category: 'Earnings', text: 'Summarize the most recent earnings report for {TICKER}.' },
  { label: 'News catalysts', category: 'Stock Analysis', text: 'What recent news might explain the move in {TICKER}?' },
  { label: 'Similar companies', category: 'Stock Analysis', text: 'Which stocks on my watchlist are similar to {TICKER}?' },
  { label: 'Key competitors', category: 'Stock Analysis', text: 'Who are the main competitors of {TICKER}?' },
  { label: 'Trend and momentum', category: 'Technical', text: 'Describe the trend and momentum of {TICKER} across timeframes.' },
  { label: 'Fundamental profile', category: 'Fundamental', text: 'Summarize the available fundamental data for {TICKER}.' },
  { label: 'Risk factors', category: 'Risk', text: 'What risks should I research for {TICKER}?' },
  { label: 'Compare watchlists', category: 'Comparison', text: 'Compare the tickers and sectors in the attached watchlists.' },
] as const;

export function terminalComposerTrigger(value: string, caret: number) {
  const match = /(?:^|[\s([{])([@/])([\p{L}\p{M}\p{N}_.-]*)$/u.exec(value.slice(0, caret));
  if (!match) return undefined;
  const [, shortcut, query] = match;
  const kind = shortcut === '/' ? 'prompt' : 'context';
  return { kind, start: caret - query.length - 1, end: caret, query };
}

export function insertTerminalPrompt(draft: string, start: number, end: number, prompt: string) {
  const before = draft.slice(0, start);
  const after = draft.slice(end);
  const prefix = before && /[^\s([{]$/.test(before) ? ' ' : '';
  const suffix = after && !/^[\s,.!?;:)\]]/.test(after) ? ' ' : '';
  const available = Math.max(0, TERMINAL_INPUT_LIMIT - before.length - after.length);
  const insertion = (prefix + prompt.trim() + suffix).slice(0, available);
  return { value: before + insertion + after, caret: before.length + insertion.length };
}
