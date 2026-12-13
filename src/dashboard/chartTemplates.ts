export type ChartTemplate<View> = { name: string; view: View };
export type ChartSettings<View> = { view: View; templates?: ChartTemplate<View>[]; active?: string };

export const MAX_CHART_TEMPLATES = 30;

export function validChartSettings<View>(settings: ChartSettings<View>, validView: (view: View) => boolean) {
  if (!settings || !validView(settings.view)) return false;
  const { active, templates } = settings;
  return (templates === undefined || Array.isArray(templates) && templates.length <= MAX_CHART_TEMPLATES &&
    templates.every(template => template && typeof template.name === 'string' && !!template.name.trim() &&
      template.name.length <= 60 && validView(template.view)) &&
    new Set(templates.map(template => template.name.toLowerCase())).size === templates.length) &&
    (active === undefined || templates?.some(template => template.name === active));
}
