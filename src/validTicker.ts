export const validTicker = (symbol: string) => /^[A-Z0-9.-]{1,12}$/.test(symbol);
