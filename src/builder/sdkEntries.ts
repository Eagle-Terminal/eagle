export type SdkEntry = {
  kind: 'Panel' | 'Indicator' | 'Metric';
  group: string;
  name: string;
  description: string;
  code: string;
};

function group(kind: SdkEntry['kind'], group: string, rows: [string, string, string][]): SdkEntry[] {
  return rows.map(([name, description, code]) => ({ kind, group, name, description, code }));
}

// The editor and reference use the same names. Panel snippets belong inside Panel().
export const sdkEntries: SdkEntry[] = [
  ...group('Panel', 'Market data', [
    ['eagle.history', 'Read up to 5,000 closed bars. Up to 128 symbol and interval pairs sharing 120,000 bars per panel. Handle an empty array while Eagle loads the series and redraws.',
      `eagle.history(symbol, {
  period: "D", limit: 63,
  fields: ["openTime", "close"]
})`],
    ['eagle.get', 'Read fields for a symbol in the current timeframe. Eagle can load its history on demand. Missing values return null.',
      'eagle.get(symbol, ["price", "changePct", "rsi14"])'],
    ['eagle.universeInfo', 'Inspect membership and coverage (complete, partial or unavailable). Use all, SP500, NASDAQ100, DowJones, Russell2000, sector:Name, industry:Name or watchlist:Name. Membership depends on the Eagle directory.',
      'eagle.universeInfo("SP500")'],
    ['eagle.quotes', 'Page through the latest closed daily quotes. Request up to 5,000 symbols and 32 market fields, with 120,000 values in total. Check coverage.received, missing and sessions. Use daily price, changePct, volume, sma50, sma200, rsi14, sector or industry.',
      'eagle.quotes(["AAPL", "MSFT"], { fields: ["symbol", "price", "changePct"] })'],
    ['eagle.universe', 'List the tickers loaded for a period or resolve a named universe without downloading prices.',
      'eagle.universe({ period: "D" })'],
    ['eagle.scan', 'Filter and rank before paging. Symbol lists follow the panel interval. Named universes use daily quotes in local panels. Use eagle.quotes for daily prices on a list. Omit universe for loaded data. Returns rows, offset and total. Use limit (1–500) and offset to page.',
      `eagle.scan({
  universe: "SP500",
  fields: ["symbol", "price", "changePct"],
  filters: { changePct: { gt: 0 } },
  sort: "changePct", order: "desc", limit: 10
})`],
    ['eagle.security', 'Align the last confirmed value from another interval with each chart bar.',
      'eagle.security("", "W", { ta: "ema", args: [10] })'],
    ['eagle.context', 'Read the active data source, interval and SDK version.',
      'eagle.context()'],
  ]),
  ...group('Panel', 'Charts', [
    ['Eagle.Chart', 'Draw a native chart. Give each chart a stable ID within its panel.',
      `<Eagle.Chart id="price">
  <Eagle.LineSeries name="Close" data={bars}/>
</Eagle.Chart>`],
    ['Eagle.LineSeries', 'Add a line to a chart using bars, numbers or pairs of time and value.',
      '<Eagle.LineSeries name="Price" data={bars.slice(-63)}/>'],
    ['Eagle.PriceAxis', 'Choose the price scale position or omit the axis to inherit the user preference.',
      '<Eagle.PriceAxis position="right"/>'],
    ['Eagle.ReferenceLine', 'Mark a fixed level on a chart.',
      '<Eagle.ReferenceLine value={0} label="Base"/>'],
    ['ta.ema', 'Compute a moving average on the current chart. Skip any missing initial values.',
      'ta.ema(21).at(-1)'],
  ]),
  ...group('Panel', 'Layout and controls', [
    ['Eagle.Panel', 'Use the native panel layout and the current Eagle theme.',
      `<Eagle.Panel>
  <Eagle.Topbar>
    <Eagle.Metric label="Symbol" value={symbol}/>
  </Eagle.Topbar>
  <Eagle.Chart id="price">
    <Eagle.LineSeries data={bars}/>
  </Eagle.Chart>
</Eagle.Panel>`],
    ['Eagle.Topbar', 'Place controls in the header as a direct child of Eagle.Panel.',
      `<Eagle.Topbar>
  <Eagle.Metric label="Last" value={bars.at(-1)?.close}/>
</Eagle.Topbar>`],
    ['Eagle.Toggle', 'Bind a checkbox to a boolean in state. Read it with state.showVolume.',
      '<Eagle.Toggle label="Volume" bind="showVolume"/>'],
    ['Eagle.Select', 'Bind a menu to a field in state. Use the same fallback when reading the range.',
      `<Eagle.Select label="Range" bind="range"
  value="3M" options={["1M", "3M", "6M", "1Y"]}/>`],
    ['ui.table', 'Render a sortable table using the requested column keys.',
      `ui.table("Watchlist",
  eagle.query({ fields: ["symbol", "price"] }),
  ["symbol", "price"]
)`],
  ]),
  ...group('Panel', 'Linked panels', [
    ['eagle.events.emit', 'Send a named message to linked panels from an interaction handler.',
      `<Eagle.Button onClick={() =>
  eagle.events.emit("pick", { symbol })
}>Share symbol</Eagle.Button>`],
    ['eagle.events.on', 'Subscribe during render. Store the received symbol in panel state.',
      `eagle.events.on("pick", data => {
  if (typeof data?.symbol === "string")
    state.selected = data.symbol
})`],
  ]),
  ...group('Panel', 'Registry', [
    ['eagle.search', 'Find fields and components by name, ID or alias.',
      'eagle.search("rsi", { limit: 10 })'],
    ['eagle.describe', 'Inspect a field’s unit, description and availability.',
      'eagle.describe("rsi14")'],
    ['eagle.list', 'Browse available fields by page.',
      `eagle.list("", {
  kind: "field", status: "available",
  offset: 0, limit: 25
})`],
  ]),
  ...group('Indicator', 'Pine script', [
    ['indicator', 'Set the study name. Enable overlay to draw on the price scale.',
      'indicator("Trend", overlay=true)'],
    ['input.int', 'Make a positive integer available as an input.',
      'length = input.int(14, "Period", minval=1)'],
    ['close', 'Read the current close. Use brackets to look back a number of bars.',
      'close - close[1]'],
    ['plot', 'Draw a series with its own label, color and line width.',
      'plot(close, "Price", color.orange, 2)'],
    ['request.security', 'Read an expression on a different interval, subject to available history.',
      'request.security(syminfo.tickerid, "W", close)'],
  ]),
  ...group('Indicator', 'Technical analysis', [
    ['ta.ema', 'Compute the exponential moving average of closes.',
      'ta.ema(close, 21)'],
    ['ta.sma', 'Compute a simple moving average of closes.',
      'ta.sma(close, 50)'],
    ['ta.rsi', 'Measure relative strength over a lookback period.',
      'ta.rsi(close, 14)'],
    ['ta.crossover', 'Detect the first bar on which the fast average crosses above the slow one.',
      'ta.crossover(ta.ema(close, 9), ta.ema(close, 21))'],
    ['ta.macd', 'Return the MACD line, its signal and a histogram.',
      '[macd, signal, hist] = ta.macd(close, 12, 26, 9)'],
    ['ta.bb', 'Return the middle, upper and lower Bollinger bands.',
      '[basis, upper, lower] = ta.bb(close, 20, 2)'],
  ]),
  ...group('Metric', 'Price and trend', [
    ['PRICE', 'Latest available price for the screener row.',
      'PRICE'],
    ['MA200', 'Distance above or below the 200-day moving average, in percent.',
      '(PRICE / MA200 - 1) * 100'],
    ['PCT_D', 'Daily percentage change. Compare it to zero to find advancing symbols.',
      'PCT_D > 0'],
    ['PCT_WTD', 'Combine a weekly gain with a price above the 200-day average.',
      'PCT_WTD > 0 && PRICE > MA200'],
    ['RS', 'Filter on the relative strength field.',
      'RS >= 80'],
  ]),
  ...group('Metric', 'Range and fundamentals', [
    ['ATR', 'Average true range. Normalize by price to express it as a percentage.',
      '100 * ATR / PRICE'],
    ['ADR', 'Average daily range for the current symbol.',
      'ADR'],
    ['EPS', 'Check for positive earnings per share.',
      'EPS > 0'],
    ['MARKET_CAP', 'Market capitalization of the company.',
      'MARKET_CAP'],
    ['DIVIDEND_YIELD', 'Filter symbols with a positive dividend yield.',
      'DIVIDEND_YIELD > 0'],
  ]),
];
