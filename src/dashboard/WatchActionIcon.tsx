const actionIcons = {
  ascending: 'M6 13V3m-3 3 3-3 3 3m1 4h3m-3 3h4',
  descending: 'M6 3v10m-3-3 3 3 3-3m1-4h3m-3-3h4',
  alphabetical: 'm2 8 2-5 2 5M3 6h2m4 3h4l-4 4h4',
  screener: 'M2 3h12l-4.5 5v4l-3 1V8z',
  columns: 'M2 3h12v10H2zM6 3v10m4-10v10',
  charts: 'M2 12V3m0 9h12M4 10l3-4 3 2 4-5',
  seasonality: 'M2 8c2.4-6 4.6-6 7 0s4.6 6 7 0',
  heatmap: 'M2 3h12v10H2zM6 3v10m4-10v10M2 6.3h12M2 9.6h12',
  alert: 'M4 11h8l-1-2V6a3 3 0 0 0-6 0v3zm3 2h2',
  note: 'M3 2h7l3 3v9H3zM6 7h4M6 10h4',
  news: 'M2 3h12v10H2zM4 5h3v3H4zM9 5h3m-3 3h3M4 11h8',
  fundamentals: 'M2 13h12M4 11V8m4 3V4m4 7V6',
  add: 'M2 5h5l2 2h5v7H2zM8 8v5m-2.5-2.5h5',
  select: 'M2 3h12v10H2zm3 5 2 2 4-4',
  edit: 'm3 10-1 4 4-1 8-8-3-3zm6-6 3 3',
  duplicate: 'M5 2h9v10H5zM2 5v9h9',
  move: 'M2 4h4l2 2h6v7H2zm3 5h6m-2-2 2 2-2 2',
  copy: 'M5 2h9v10H5zM2 5v9h9',
  share: 'M8 11V2m-3 3 3-3 3 3M5 7H2v7h12V7h-3',
  delete: 'M2 5h12M5 5V2h6v3M4 5l1 9h6l1-9M7 7v5m2-5v5',
} as const;

export function WatchActionIcon({ kind }: { kind: keyof typeof actionIcons }) {
  return <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d={actionIcons[kind]} /></svg>;
}
