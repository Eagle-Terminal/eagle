/**
 * Says when to stop repeating a scenario that fails. The same failure twice in a row, three failures of any kind, or one run that
 * reached its own time limit: repeating it would only spend the same minutes again. `known` is the failure that stopped it last time,
 * so a new attempt that fails the same way stops at once.
 */
export function breaker(known) {
  let last = known, total = 0;
  const kind = text => text.replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
  return {
    passed() { last = undefined; },
    /** The reason to stop, or undefined to go on. */
    failed(text, timedOut = false) {
      const now = kind(text), same = now === last;
      last = now; total++;
      return timedOut ? 'the run reached its time limit' : same ? 'the same failure again' : total >= 3 ? 'three failures' : undefined;
    },
    get kind() { return last; },
  };
}
