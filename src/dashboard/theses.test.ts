import assert from 'node:assert/strict';
import { test } from 'node:test';
import { thesisDocument } from './thesisDocument.ts';
import { parseSharedThesis, thesisSections, thesisTemplates, validThesis } from './theses.ts';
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
    assert.ok(validThesis(draft));
    assert.equal(thesisSections(draft)[0].text, report.body);
  }
});

test('exports escaped content and the recorded review', () => {
  const document = thesisDocument(report);
  assert.doesNotMatch(document, /<script>/);
  assert.match(document, /&lt;script&gt;Example/);
  assert.match(document, /Research &amp; observations/);
  assert.match(document, /<span>Approved<\/span>/);
  assert.match(document, /Personal review/);
});

test('a Team export treats only the server reviews as audit decisions', () => {
  assert.deepEqual(parseSharedThesis(JSON.stringify(report)), report);
  assert.equal(parseSharedThesis('{}'), undefined);
  const pending = thesisDocument(report, []);
  assert.match(pending, /<span>Pending review<\/span>/);
  assert.doesNotMatch(pending, /Personal review/);
  const reviewed = thesisDocument(report, [{ ...report.audit[0], actor: '@manager', action: 'Changes requested', comment: 'Needs evidence' }]);
  assert.match(reviewed, /<span>Changes requested<\/span>/);
  assert.match(reviewed, /Needs evidence/);
});

test('uses custom section headings in saved and exported reports while keeping template defaults', () => {
  const customized = { ...report, sectionTitles: ['', 'Research <notes>', 'Next steps'] };
  assert.ok(validThesis(customized));
  assert.deepEqual(thesisSections(customized).map(section => section.title), ['Summary', 'Research <notes>', 'Next steps']);
  assert.match(thesisDocument(customized), /<h2>Research &lt;notes&gt;<\/h2>/);
  assert.equal(validThesis({ ...customized, sectionTitles: ['Too few'] }), false);
});
