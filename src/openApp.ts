/** The terminal, with the code of the chart downloading beside it: nearly every dashboard has one, and it would only be asked for after the first render. */
export async function openApp() {
  const app = import('./App.tsx');
  void import('./chart/ChartPanel.tsx').catch(() => {}); // the first chart asks for it again, and shows the failure
  return (await app).App;
}
