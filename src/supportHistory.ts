export const supportChannels = { ai: 'AI assistant', human: 'Human support' } as const;
export type SupportChannel = keyof typeof supportChannels;
export type SupportMessage = { id: string; text: string; createdAt: number };
export type SupportHistory = Partial<Record<SupportChannel, SupportMessage[]>>;
export const SUPPORT_MESSAGE_LENGTH = 4000;

export function isSupportChannel(value: string): value is SupportChannel {
  return Object.hasOwn(supportChannels, value);
}

export function validSupportMessage(message: SupportMessage) {
  return !!message && typeof message.id === 'string' && !!message.id && message.id.length <= 80 &&
    typeof message.text === 'string' && !!message.text.trim() && message.text.length <= SUPPORT_MESSAGE_LENGTH &&
    Number.isSafeInteger(message.createdAt) && message.createdAt >= 0 && message.createdAt <= 8_640_000_000_000_000;
}

export function validSupportHistory(history: SupportHistory) {
  return !!history && typeof history === 'object' && !Array.isArray(history) &&
    Object.entries(history).every(([channel, messages]) => isSupportChannel(channel) && Array.isArray(messages) &&
      messages.every(validSupportMessage) && new Set(messages.map(message => message.id)).size === messages.length);
}
