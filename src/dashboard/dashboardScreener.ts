export const SCREEN_OPERATORS = ['>', '>=', '<', '<=', '='] as const;
export type ScreenOperator = typeof SCREEN_OPERATORS[number];
export type ScreenFilter = { field: string; operator: ScreenOperator; value: number };
export type DashboardScreen = {
  id: string;
  name: string;
  listId?: string;
  columnSet?: string;
  match: 'all' | 'any';
  filters: ScreenFilter[];
};

export const MAX_SCREEN_FILTERS = 20;
export const MAX_SAVED_SCREENS = 100;

export function validDashboardScreens(value: unknown): value is DashboardScreen[] {
  const validText = (text: unknown) => typeof text === 'string' && !!text.trim() && text.length <= 80;
  if (!Array.isArray(value) || value.length > MAX_SAVED_SCREENS) return false;
  return value.every(screen => screen && validText(screen.id) && validText(screen.name) &&
    (screen.listId === undefined || validText(screen.listId)) &&
    (screen.columnSet === undefined || validText(screen.columnSet)) &&
    (screen.match === 'all' || screen.match === 'any') && Array.isArray(screen.filters) &&
    screen.filters.length <= MAX_SCREEN_FILTERS && screen.filters.every((filter: ScreenFilter) =>
      filter && typeof filter.field === 'string' && /^[A-Z_][A-Z_0-9]{0,31}$/.test(filter.field) &&
      SCREEN_OPERATORS.includes(filter.operator) && Number.isFinite(filter.value))) &&
    new Set(value.map(screen => screen.id)).size === value.length;
}

export function matchesScreen(
  screen: Pick<DashboardScreen, 'match' | 'filters'>,
  read: (field: string) => number | boolean | undefined,
) {
  function matches(filter: ScreenFilter) {
    const value = read(filter.field);
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    switch (filter.operator) {
      case '>': return value > filter.value;
      case '>=': return value >= filter.value;
      case '<': return value < filter.value;
      case '<=': return value <= filter.value;
      case '=': return value === filter.value;
    }
  }
  return !screen.filters.length || (screen.match === 'all' ? screen.filters.every(matches) : screen.filters.some(matches));
}
