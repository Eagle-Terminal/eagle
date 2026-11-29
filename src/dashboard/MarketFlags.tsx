import { WATCH_FLAG_IDS, WATCH_FLAGS } from './marketData.ts';
import type { WatchFlag } from './marketData.ts';

export function PinIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" /><path className="pin-stem" d="M12 15v7" /></svg>;
}

export function FlagIcon() {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 14V2m0 1h9l-2 3 2 3H3" /></svg>;
}

export function FlagPalette({ value, onSelect }: { value?: WatchFlag; onSelect: (flag: WatchFlag) => void }) {
  return <div className="market-flag-palette">
    {WATCH_FLAG_IDS.map(flag => <button type="button" key={flag} role="menuitemradio" aria-label={WATCH_FLAGS[flag].label}
      aria-checked={value === flag} title={WATCH_FLAGS[flag].label} data-flag={flag} tabIndex={-1}
      onClick={() => onSelect(flag)}><FlagIcon /></button>)}
  </div>;
}
