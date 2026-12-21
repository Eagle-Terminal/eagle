// Supplemental histories and quote pages share the same background budget.
// A visible chart still starts its own loads immediately.
const queue: (() => void)[] = [];
let slots = 3;

export async function panelRequest<T>(load: () => Promise<T>): Promise<T> {
  if (slots) slots--;
  else await new Promise<void>(resume => queue.push(resume));
  try {
    return await load();
  } finally {
    const next = queue.shift();
    if (next) next();
    else slots++;
  }
}
