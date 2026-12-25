import { accessSession } from '../eagleFetch.ts';

// Changing dashboards unmounts every panel. The last good answer is reused while the panel, had it stayed open,
// would still be waiting for its next refresh: nothing is shown for longer than before. It never outlives the session.
const answers = new Map<string, { at: number; session: unknown; value: unknown }>();

export function keepFeed(key: string, value: unknown) {
  answers.delete(key);
  if (answers.size >= 60) answers.delete(answers.keys().next().value!);
  answers.set(key, { at: Date.now(), session: accessSession(), value });
}

/** `left`: how long until this answer is due for its refresh. */
export function recentFeed<T>(key: string, refreshMs: number): { value: T; left: number } | undefined {
  const answer = answers.get(key);
  if (!answer) return undefined;
  const left = answer.at + refreshMs - Date.now();
  // A clock set back would make the answer look new for longer than one period.
  if (answer.session !== accessSession() || left <= 0 || left > refreshMs) {
    answers.delete(key);
    return undefined;
  }
  return { value: answer.value as T, left };
}
