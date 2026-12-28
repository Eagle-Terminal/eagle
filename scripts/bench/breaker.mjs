/**
 * Says when to stop repeating a scenario that fails: repeating the same failure only spends the same minutes again.
 * - `skip`: this version failed the same way twice, or three times in any way. The others go on.
 * - `stop`: two versions in a row failed the same way, or a run reached its own time limit. The scenario itself is suspect.
 * `known` is the failure that stopped it last time, so a new attempt that fails the same way stops at once.
 */
export function breaker(known) {
  let last = known;
  const sides = new Map();
  const kind = text => text.replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
  return {
    passed() { last = undefined; },
    failed(side, text, timedOut = false) {
      const now = kind(text), before = sides.get(side) ?? [], again = now === last;
      last = now; sides.set(side, [...before, now]);
      return timedOut || (again && before.at(-1) !== now) ? 'stop' : before.includes(now) || before.length >= 2 ? 'skip' : undefined;
    },
    get kind() { return last; },
  };
}
