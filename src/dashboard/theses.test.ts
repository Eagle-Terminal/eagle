import assert from 'node:assert/strict';
import { test } from 'node:test';
import { thesisDocument } from './thesisDocument.ts';
import { parseSharedThesis, thesisSections, thesisTemplates } from './theses.ts';
import type { Thesis } from './theses.ts';

const report: Thesis = {
  id: 'report', title: '<script>Example</script>', template: 'brief', body: 'Research & observations', fields: ['Evidence', 'Wait'],
  source: { id: 'note', title: 'Source note' }, revision: 1,
  audit: [{ id: 'review', at: '2026-01-02T00:00:00.000Z', actor: 'Author', action: 'Approved', comment: 'Personal review' }],
};

test('preserves the note body with each of the six thesis layouts', () => {
  assert.equal(new Set(thesisTemplates.map(template => template.id)).size, 6);
  for (const template of thesisTemplates) {
    const draft = { ...report, template: template.id, fields: template.fields.map(() => '') };
    assert.deepEqual(parseSharedThesis(JSON.stringify(draft)), draft);
    assert.equal(thesisSections(draft)[0].text, report.body);
  }
});

test('exports escaped content and shows the Team review status separately', () => {
  const document = thesisDocument(report, []);
  assert.doesNotMatch(document, /<script>/);
  assert.match(document, /&lt;script&gt;Example/);
  assert.match(document, /Research &amp; observations/);
  assert.match(document, /Pending review/);
  assert.match(document, /Personal review/);
});
