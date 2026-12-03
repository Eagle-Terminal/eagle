import { useEffect, useRef } from 'react';
import type { MarketId } from './marketSessions.ts';

function playBell(context: AudioContext) {
  const start = context.currentTime + 0.01;
  const partials = [
    { frequency: 1480, gain: 0.1, duration: 0.14 },
    { frequency: 2195, gain: 0.045, duration: 0.085 },
    { frequency: 3420, gain: 0.024, duration: 0.045 },
  ];
  for (let strike = 0; strike < 3; strike++) {
    const time = start + strike * 0.15;
    for (const { frequency, gain, duration } of partials) {
      const tone = context.createOscillator();
      const envelope = context.createGain();
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.0001, time);
      envelope.gain.exponentialRampToValueAtTime(gain, time + 0.002);
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      tone.connect(envelope);
      envelope.connect(context.destination);
      tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
      tone.start(time);
      tone.stop(time + duration);
    }
  }
}

export function useMarketStatusSound(market: MarketId, open: boolean | undefined, enabled: boolean) {
  const audio = useRef<AudioContext | null>(null);
  const previous = useRef({ market, open, enabled });

  useEffect(() => {
    if (!enabled || typeof window.AudioContext !== 'function') return;
    function unlock() {
      try {
        const context = audio.current ??= new window.AudioContext();
        if (context.state !== 'running') void context.resume().catch(() => {});
      } catch {
        // Audio can be unavailable in the browser or on this device.
      }
    }
    const interactions = ['pointerdown', 'pointerup', 'keydown'] as const;
    for (const event of interactions) window.addEventListener(event, unlock, true);
    if (navigator.userActivation?.hasBeenActive) unlock();

    return () => {
      for (const event of interactions) window.removeEventListener(event, unlock, true);
      const context = audio.current;
      audio.current = null;
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
  }, [enabled]);

  useEffect(() => {
    const last = previous.current;
    previous.current = { market, open, enabled };
    const context = audio.current;
    if (enabled && last.enabled && market === last.market && open !== undefined &&
      last.open !== undefined && open !== last.open && context?.state === 'running') playBell(context);
  }, [market, open, enabled]);
}
