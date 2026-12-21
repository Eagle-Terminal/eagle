import { memo } from 'react';
import { symbols } from './panelData.ts';

// The native catalog is static. Editing a formula or receiving a bar should not
// rebuild every option in the preview.
export const SymbolOptions = memo(function SymbolOptions() {
  return <>{symbols.map(symbol => <option key={symbol} value={symbol}>{symbol}</option>)}</>;
});
