// The first drawing of a chart at its newest bars waits for its history and its session in progress, so that it does
// not appear partial and change right after. The wait for the session is bounded: past the deadline, the chart draws
// what it has and says that the newest bars may be out of date.
import { useEffect, useRef, useState } from 'react';

const DEFAULT_DEADLINE_MS = 3000;
let deadline = DEFAULT_DEADLINE_MS;

/** The longest a ready history waits for its session in progress (tests). */
export function configureOpeningSession({ deadlineMs = DEFAULT_DEADLINE_MS } = {}) {
  deadline = deadlineMs;
}

/**
 * True once the wait of the opening `id` is over its deadline. The clock starts the first time the history is ready
 * while the session is pending, runs once per opening, and stops when the session is in. Another `id` starts again.
 */
export function useOpeningDeadline(id: string, historyReady: boolean, sessionPending: boolean) {
  const current = useRef({ id, waiting: false });
  if (current.current.id !== id) current.current = { id, waiting: false };
  const opening = current.current;
  if (historyReady && sessionPending) opening.waiting = true;
  const [expired, setExpired] = useState<object>();
  const running = opening.waiting && sessionPending && expired !== opening ? opening : undefined;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setExpired(running), deadline);
    return () => clearTimeout(timer);
  }, [running]);
  return expired === opening;
}
