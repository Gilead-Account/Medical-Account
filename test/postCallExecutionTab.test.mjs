import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { checklistDateLabel, createChecklistEditor, sortChecklistRows } from '../src/lib/postLaunchChecklist.js';

const row = { id: 'task-1', status: 'Not Started', comments: '', description: 'Education', dueDate: '2027-04-04' };
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('sorts chronologically with alphabetical ties, empty dates last in both directions, and sortable fields', () => {
  const rows = [
    { ...row, id: 'missing', dueDate: null },
    { ...row, id: 'later', dueDate: '2028-01-01' },
    { ...row, id: 'z', description: 'Zeta' },
    { ...row, id: 'a', description: 'Alpha' },
  ];
  assert.deepEqual(sortChecklistRows(rows).map((item) => item.id), ['a', 'z', 'later', 'missing']);
  assert.deepEqual(sortChecklistRows(rows, { key: 'dueDate', direction: 'desc' }).map((item) => item.id), ['later', 'a', 'z', 'missing']);
  assert.equal(sortChecklistRows(rows, { key: 'description', direction: 'asc' })[0].id, 'a');
  assert.equal(checklistDateLabel('2027-04-04'), '04/04/2027');
  assert.equal(checklistDateLabel('2027-02-30'), 'Not provided');
  assert.equal(checklistDateLabel(null), 'Not provided');
});

test('failed comments retain a draft across hydration and can retry on blur; unchanged comments do not write', async () => {
  let fail = true;
  let writes = 0;
  const editor = createChecklistEditor({ rows: [row], save: async (id, patch) => {
    writes += 1;
    if (fail) throw new Error('Network unavailable');
    return { id, ...patch };
  } });
  await editor.saveComments(row.id);
  assert.equal(writes, 0);
  editor.setDraft(row.id, 'Discussed clinical questions\nFollow-up planned');
  await editor.saveComments(row.id);
  assert.equal(editor.getSnapshot().rows[0].comments, '');
  assert.match(editor.getSnapshot().edits[row.id].commentsError, /Network unavailable/);
  editor.hydrate([{ ...row }]);
  assert.equal(editor.hasUnsavedWork(), true);
  fail = false;
  await editor.saveComments(row.id);
  assert.equal(editor.getSnapshot().rows[0].comments, 'Discussed clinical questions\nFollow-up planned');
  assert.equal(editor.hasUnsavedWork(), false);
  await editor.saveComments(row.id);
  assert.equal(writes, 2);
  editor.setDraft(row.id, '');
  await editor.saveComments(row.id);
  assert.equal(editor.getSnapshot().rows[0].comments, '');
});

test('status rollback preserves a successful comment and independent save feedback', async () => {
  const status = deferred();
  const comments = deferred();
  const patches = [];
  const editor = createChecklistEditor({ rows: [row], onSaved: (patch) => patches.push(patch),
    save: (id, patch) => ('status' in patch ? status.promise : comments.promise).then(() => ({ id, ...patch })),
  });
  editor.setDraft(row.id, 'Education complete');
  const savingStatus = editor.saveStatus(row.id, 'Completed');
  const savingComments = editor.saveComments(row.id);
  assert.equal(editor.getSnapshot().edits[row.id].statusValue, 'Completed');
  assert.equal(editor.hasUnsavedWork(), true);
  comments.resolve();
  await savingComments;
  status.reject(new Error('Status failed'));
  await savingStatus;
  assert.equal(editor.getSnapshot().rows[0].status, 'Not Started');
  assert.equal(editor.getSnapshot().rows[0].comments, 'Education complete');
  assert.equal(editor.getSnapshot().edits[row.id].statusValue, undefined);
  assert.match(editor.getSnapshot().edits[row.id].statusError, /Status failed/);
  assert.deepEqual(patches, [{ id: row.id, comments: 'Education complete' }]);
});

test('pending saves disable duplicate writes and row access errors remain visible', async () => {
  let calls = 0;
  const gate = deferred();
  const editor = createChecklistEditor({ rows: [row], save: async () => {
    calls += 1;
    await gate.promise;
    throw Object.assign(new Error('Contact your CRM administrator.'), { code: 'CHECKLIST_ACCESS_DENIED' });
  } });
  const first = editor.saveStatus(row.id, 'Completed');
  await editor.saveStatus(row.id, 'Completed');
  await tick();
  assert.equal(calls, 1);
  gate.resolve();
  await first;
  assert.equal(editor.getSnapshot().edits[row.id].accessDenied, true);
});

test('Medical page has the five columns, two statuses, accessible edits and no switcher or dashboard', async () => {
  const page = await readFile(new URL('../src/pages/PostCallExecution/index.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/pages/PostCallExecution/PostCallExecution.css', import.meta.url), 'utf8');
  assert.match(page, /Medical Post Launch Checklist/);
  assert.match(page, /aria-sort=/);
  assert.match(page, /maxLength=\{COMMENT_LIMIT\}/);
  assert.match(page, /onBlur=/);
  assert.match(page, /No Medical post-launch checklist items are available for this Account\./);
  assert.doesNotMatch(page, /Checklist Function|Commercial|Market Access|Guidance|Resources|reach|KPI|role="(?:tab|tablist)"/);
  assert.match(css, /max-width: 1100px/);
  assert.match(css, /orientation: landscape/);
  assert.match(css, /pointer: coarse/);
});
