export const thesisTemplates = [
  { id: 'brief', name: 'Executive Brief', section: 'Summary', fields: ['Key points', 'Decision'] },
  { id: 'investment', name: 'Investment Memo', section: 'Investment thesis', fields: ['Catalysts', 'Risks', 'Recommendation'] },
  { id: 'trade', name: 'Trade Setup', section: 'Setup', fields: ['Entry plan', 'Invalidation', 'Exit plan'] },
  { id: 'risk', name: 'Risk Review', section: 'Risk overview', fields: ['Exposure', 'Scenarios', 'Mitigations'] },
  { id: 'portfolio', name: 'Portfolio Review', section: 'Portfolio context', fields: ['Position fit', 'Alternatives', 'Next steps'] },
  { id: 'client', name: 'Client Report', section: 'Overview', fields: ['Rationale', 'Key risks', 'Outlook'] },
] as const;

export const thesisDecisions = ['Approved', 'Changes requested', 'Declined'] as const;
export type ThesisDecision = typeof thesisDecisions[number];
export type ThesisTemplateId = typeof thesisTemplates[number]['id'];
export type ThesisDraft = { title: string; template: ThesisTemplateId; body: string; fields: string[]; sectionTitles?: string[] };
export type ThesisAudit = { id: string; at: string; actor: string; action: 'Created' | 'Updated' | ThesisDecision; comment?: string };
export type Thesis = ThesisDraft & { id: string; source: { id: string; title: string }; revision: number; audit: ThesisAudit[] };

export const thesisTemplate = (id: ThesisTemplateId) => thesisTemplates.find(template => template.id === id)!;
const textWithin = (value: unknown, length: number): value is string => typeof value === 'string' && value.length <= length;
const dateValid = (value: unknown): value is string => textWithin(value, 30) && Number.isFinite(Date.parse(value));

export function validThesis(value: Thesis) {
  if (!value || !textWithin(value.id, 80) || !value.id || !textWithin(value.title, 160) || !value.title.trim() ||
      !textWithin(value.body, 40_000) || !value.source || !textWithin(value.source.id, 80) || !textWithin(value.source.title, 160) ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.audit) || !value.audit.length) return false;
  const template = thesisTemplates.find(item => item.id === value.template);
  return !!template && Array.isArray(value.fields) && value.fields.length === template.fields.length &&
    (value.sectionTitles === undefined || Array.isArray(value.sectionTitles) && value.sectionTitles.length === template.fields.length + 1 &&
      value.sectionTitles.every(title => textWithin(title, 80))) &&
    value.fields.every(field => textWithin(field, 5000)) && value.audit.every(event => event && textWithin(event.id, 80) &&
      dateValid(event.at) && textWithin(event.actor, 80) && (event.action === 'Created' || event.action === 'Updated' ||
        thesisDecisions.includes(event.action)) && (event.comment === undefined || textWithin(event.comment, 2000)));
}

export function validTheses(values: Thesis[]) {
  return Array.isArray(values) && values.every(validThesis) && new Set(values.map(value => value.id)).size === values.length;
}

export function parseSharedThesis(text: string): Thesis | undefined {
  try {
    const report = JSON.parse(text);
    return validThesis(report) ? report : undefined;
  } catch { return undefined; }
}

export function latestThesisDecision(audit: readonly ThesisAudit[]) {
  const action = audit.at(-1)?.action;
  return action && action !== 'Created' && action !== 'Updated' ? action : 'Pending review';
}

export function thesisSections(draft: ThesisDraft) {
  const template = thesisTemplate(draft.template);
  return [template.section, ...template.fields].map((title, index) => ({
    title: draft.sectionTitles?.[index]?.trim() || title,
    text: index === 0 ? draft.body : draft.fields[index - 1] ?? '',
  }));
}
