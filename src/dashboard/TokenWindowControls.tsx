import type { ReactNode } from 'react';
import { DEX_TOKENS, DEX_WINDOWS } from './dexFlow.ts';
import type { DexFlowSettings } from './dexFlow.ts';

/** Token e janela dos painéis on-chain; o que for próprio de cada um entra no meio. */
export function TokenWindowControls<T extends DexFlowSettings>({ settings, onSettings, children }: Readonly<{
  settings: T;
  onSettings: (settings: T) => void;
  children?: ReactNode;
}>) {
  return <div className="news-controls">
    <select aria-label="Token" value={settings.token}
      onChange={event => onSettings({ ...settings, token: event.target.value })}>
      {DEX_TOKENS.map(token => <option key={token.symbol} value={token.symbol}>
        {token.symbol} · {token.name}
      </option>)}
    </select>
    {children}
    <fieldset className="news-feeds" aria-label="Flow window">
      {DEX_WINDOWS.map(item => <button key={item.id} type="button" data-on={settings.window === item.id || undefined}
        aria-pressed={settings.window === item.id} onClick={() => onSettings({ ...settings, window: item.id })}>
        {item.name}
      </button>)}
    </fieldset>
  </div>;
}
