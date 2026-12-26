export const APP_SECTIONS = ['CORE', 'VISUALIZATIONS', 'RESEARCH', 'ON-CHAIN', 'JOURNAL', 'TOOLS'] as const;
export type AppSection = typeof APP_SECTIONS[number];
export const CATALOG_SECTIONS = ['FAVORITES', ...APP_SECTIONS] as const;
export type CatalogSection = typeof CATALOG_SECTIONS[number];
// O id da secao fica em caixa alta porque ja esta gravado assim; na tela o Eagle
// escreve so a primeira letra maiuscula, como no resto dos menus.
export const sectionLabel = (section: CatalogSection) => section.charAt(0) + section.slice(1).toLowerCase();
export type CatalogInsertion = { kind: string; side: 'before' | 'after' };
export type CatalogPreferences = {
  closed?: CatalogSection[];
  favorites?: string[];
  sections?: Partial<Record<string, AppSection>>;
  order?: Partial<Record<CatalogSection, string[]>>;
};
export const MAX_PANEL_SOURCE = 100_000;
export type CatalogEntry = { kind: string; name: string; section: AppSection; source?: string; engine?: 'jsx' };

export type CatalogApp = CatalogEntry & {
  /** Tamanho de entrada em colunas × linhas. */
  w: number;
  h: number;
};

export const APP_CATALOG: CatalogApp[] = [
  { kind: 'chart', name: 'Chart', section: 'VISUALIZATIONS', w: 8, h: 8 },
  { kind: 'bubble-chart', name: 'Bubble Chart', section: 'VISUALIZATIONS', w: 20, h: 16 },
  { kind: 'heat-map', name: 'Heat Map', section: 'VISUALIZATIONS', w: 22, h: 17 },
  { kind: 'world-map', name: 'World Map', section: 'VISUALIZATIONS', w: 26, h: 20 },
  { kind: 'performance-chart', name: 'Performance Chart', section: 'VISUALIZATIONS', w: 17, h: 16 },
  { kind: 'watchlist', name: 'Watchlist', section: 'CORE', w: 6, h: 8 },
  { kind: 'ai-terminal', name: 'AI Terminal', section: 'CORE', w: 24, h: 24 },
  { kind: 'fundamentals', name: 'Metrics', section: 'RESEARCH', w: 8, h: 16 },
  { kind: 'naaim-exposure', name: 'NAAIM Exposure', section: 'RESEARCH', w: 20, h: 15 },
  { kind: 'fear-greed', name: 'Fear & Greed', section: 'RESEARCH', w: 16, h: 14 },
  { kind: 'aaii-sentiment', name: 'AAII Sentiment', section: 'RESEARCH', w: 16, h: 12 },
  { kind: 'grotection', name: 'Grotection', section: 'RESEARCH', w: 20, h: 12 },
  { kind: 'custom-index', name: 'My Indexes', section: 'RESEARCH', w: 20, h: 14 },
  { kind: 'news', name: 'News', section: 'RESEARCH', w: 18, h: 16 },
  { kind: 'x-feed', name: 'X', section: 'RESEARCH', w: 16, h: 18 },
  { kind: 'market-status', name: 'Market Status', section: 'TOOLS', w: 14, h: 10 },
  { kind: 'dex-volume', name: 'DEX Buy/Sell Volume', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'on-chain-cvd', name: 'On-Chain CVD', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'dex-rvol', name: 'DEX Relative Volume', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'whale-volume', name: 'Whale Buy/Sell Volume', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'dex-depth', name: 'DEX Liquidity Depth', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'large-transfers', name: 'Large Transaction Volume', section: 'ON-CHAIN', w: 20, h: 13 },
  { kind: 'seasonality', name: 'Seasonality', section: 'RESEARCH', w: 36, h: 11 },
  /* A caixa chama Economic Quadrants; a chave guarda o nome velho porque os painéis
     já salvos pelo usuário apontam para ela. */
  { kind: 'investment-clock', name: 'Economic Quadrants', section: 'RESEARCH', w: 14, h: 13 },
  { kind: 'credit-cycle', name: 'Credit Quadrants', section: 'RESEARCH', w: 14, h: 13 },
  { kind: 'new-highs-lows', name: 'New Highs / Lows', section: 'RESEARCH', w: 20, h: 16 },
  { kind: 'stage-analysis', name: 'Stage Analysis', section: 'RESEARCH', w: 20, h: 16 },
  { kind: 'market-breadth', name: 'Market Breadth', section: 'RESEARCH', w: 20, h: 18 },
  { kind: 'theme-tracker', name: 'Theme Tracker', section: 'RESEARCH', w: 14, h: 16 },
  { kind: 'reports', name: 'Reports', section: 'RESEARCH', w: 12, h: 12 },
  { kind: 'industry-ranks', name: 'Industry Ranks', section: 'RESEARCH', w: 17, h: 15 },
  { kind: 'top-movers', name: 'Top Movers', section: 'RESEARCH', w: 24, h: 15 },
  { kind: 'market-brief', name: 'Market Brief', section: 'RESEARCH', w: 24, h: 22 },
  { kind: 'cot-positioning', name: 'COT Positioning', section: 'RESEARCH', w: 23, h: 18 },
  { kind: 'upgrades-downgrades', name: 'Upgrades / Downgrades', section: 'RESEARCH', w: 25, h: 17 },
  { kind: 'notes', name: 'Notes', section: 'JOURNAL', w: 8, h: 10 },
  { kind: 'open-positions', name: 'Open Positions', section: 'JOURNAL', w: 22, h: 11 },
  { kind: 'journal-trades', name: 'Trades', section: 'JOURNAL', w: 30, h: 22 },
  { kind: 'strategies', name: 'Strategies', section: 'JOURNAL', w: 24, h: 18 },
  { kind: 'strategy-results', name: 'Strategy results', section: 'JOURNAL', w: 26, h: 16 },
  { kind: 'journal-notebook', name: 'Notebook', section: 'JOURNAL', w: 30, h: 26 },
  { kind: 'journal-model-books', name: 'Model Books', section: 'JOURNAL', w: 28, h: 26 },
  { kind: 'journal-exposure', name: 'Open Journal Positions', section: 'JOURNAL', w: 14, h: 12 },
  { kind: 'journal-open-risk', name: 'Open Risk', section: 'JOURNAL', w: 14, h: 8 },
  { kind: 'journal-recent-trades', name: 'Recent Trades', section: 'JOURNAL', w: 14, h: 14 },
  { kind: 'journal-performance', name: 'Performance Overview', section: 'JOURNAL', w: 22, h: 12 },
  { kind: 'journal-pnl-curve', name: 'Realized P/L Curve', section: 'JOURNAL', w: 22, h: 22 },
  { kind: 'journal-calendar', name: 'P/L Calendar', section: 'JOURNAL', w: 21, h: 20 },
  { kind: 'team', name: 'Team', section: 'TOOLS', w: 17, h: 16 },
  { kind: 'position-size-calculator', name: 'Position Size Calculator', section: 'TOOLS', w: 17, h: 12 },
  { kind: 'earnings-calendar', name: 'Earnings Calendar', section: 'TOOLS', w: 24, h: 18 },
  { kind: 'economic-calendar', name: 'Economic Calendar', section: 'TOOLS', w: 20, h: 16 },
  { kind: 'alerts', name: 'Alerts', section: 'TOOLS', w: 6, h: 6 },
  { kind: 'separator', name: 'Separator', section: 'TOOLS', w: 12, h: 3 },
];

export function appsWithCustomEntries(custom: CatalogEntry[] = []): CatalogApp[] {
  return [...APP_CATALOG, ...custom.map(app => app.engine === 'jsx'
    ? { ...app, w: 20, h: 20 } : { ...app, w: 8, h: 8 })];
}

export function catalogSectionApps<T extends CatalogEntry>(apps: T[], section: CatalogSection, preferences?: CatalogPreferences) {
  const entries = apps.filter(app => section === 'FAVORITES'
    ? preferences?.favorites?.includes(app.kind)
    : (preferences?.sections?.[app.kind] ?? app.section) === section);
  const order = preferences?.order?.[section];
  if (!order) return entries;
  const positions = new Map(order.map((kind, index) => [kind, index]));
  return entries.sort((a, b) => (positions.get(a.kind) ?? order.length) - (positions.get(b.kind) ?? order.length));
}
