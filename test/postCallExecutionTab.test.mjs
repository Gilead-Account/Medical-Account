import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CHECKLIST_DATE_BUILD, checklistDate, checklistDateLabel, createChecklistEditor, normalizeChecklistRows, sortChecklistRows } from '../src/lib/postLaunchChecklist.js';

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
  assert.equal(checklistDateLabel('2027-04-04'), '04-04-2027');
  assert.equal(checklistDateLabel('2027-02-30'), 'Not provided');
  assert.equal(checklistDateLabel(null), 'Not provided');
});

test('accepts native CRM Date values and preserves their local calendar date', () => {
  // MyInsightsLibrary parses CRM date-only fields with new Date(year, month, day).
  // Both ends of the day must survive normalization without a UTC date shift.
  for (const date of [new Date(2027, 3, 4), new Date(2027, 3, 4, 23, 45)]) {
    assert.equal(checklistDate(date), '2027-04-04');
    assert.equal(checklistDateLabel(date), '04-04-2027');
  }
  assert.equal(checklistDate(new Date(2028, 1, 29)), '2028-02-29');
  assert.equal(checklistDate(new Date(NaN)), null);
  assert.equal(checklistDateLabel(new Date(NaN)), 'Not provided');
  assert.equal(checklistDate('2027-02-29'), null);
});

test('reads serialized CRM dates without shifting the calendar date', () => {
  for (const value of [
    '2027-4-4', ' 2027-04-04 ', '2027-04-04T00:00:00.000Z',
    '2027-04-04T00:00:00Z', '2027-04-04 00:00:00',
    '2027-04-04T00:00:00+1400', '2027-04-04T23:45:00-12:00',
  ]) {
    assert.equal(checklistDate(value), '2027-04-04', value);
    assert.equal(checklistDateLabel(value), '04-04-2027', value);
  }
  for (const value of ['2027-02-30T00:00:00Z', '2027-04-04T25:00:00Z', 'April 4', 1806796800000]) {
    assert.equal(checklistDate(value), null);
  }
});

test('accepts working Account Plan month-first dates with hyphenated display', () => {
  // The reference passes these strings directly to formatDateLabel. Veeva
  // leaves month-first dates as strings inside its formatted date cells.
  for (const [value, expected, label] of [
    ['04/04/2027', '2027-04-04', '04-04-2027'], ['4/4/2027', '2027-04-04', '04-04-2027'],
    ['04/24/2027', '2027-04-24', '04-24-2027'], ['12/31/2027', '2027-12-31', '12-31-2027'],
    ['02/29/2028', '2028-02-29', '02-29-2028'],
  ]) {
    assert.equal(checklistDate(value), expected);
    assert.equal(checklistDateLabel(value), label);
    assert.equal(checklistDate({ value, display: value, dataType: 'date' }), expected);
    assert.equal(checklistDate({ value: { value }, display: null }), expected);
    assert.equal(checklistDate({ value: null, display: value }), expected);
  }
});

test('validates month-first calendar dates and prefers their date-only display', () => {
  for (const value of ['02/29/2027', '02/30/2027', '04/31/2027', '13/04/2027', '24/04/2027', '4/4/27']) {
    assert.equal(checklistDate(value), null, value);
  }
  assert.equal(checklistDate(' 4/24/2027 '), '2027-04-24');
  assert.equal(checklistDate({ value: '2027-04-03T11:00:00.000Z', display: '04/04/2027' }), '2027-04-04');
});

test('preserves Veeva date cell display values through serialization', () => {
  // Serializing a local midnight in a positive UTC offset can put .value
  // on the previous day. The date-only display remains the CRM calendar date.
  const cell = { value: '2027-04-03T11:00:00.000Z', display: '2027-4-4', dataType: 'date' };
  assert.equal(checklistDate(cell), '2027-04-04');
  assert.equal(checklistDate({ value: { value: cell } }), '2027-04-04');
  assert.equal(checklistDate({ value: null, display: '2027-4-4' }), '2027-04-04');
  assert.equal(checklistDate({ value: '2027-04-04', display: '' }), '2027-04-04');
  assert.equal(checklistDate({ value: null, display: null }), null);
  const cyclic = {}; cyclic.value = cyclic;
  assert.equal(checklistDate(cyclic), null);
});

test('accepts native date values supplied by another browser frame', () => {
  const date = runInNewContext('new Date(2027, 3, 4)');
  assert.equal(date instanceof Date, false);
  assert.equal(checklistDate(date), '2027-04-04');
});

test('renders the normalized CRM date and exposes a notice for unavailable dates', () => {
  const require = createRequire(import.meta.url);
  const bundle = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/pages/PostCallExecution/index.jsx', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external',
    jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'import.meta': '{"env":{}}' },
    alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
  const Page = module.exports.default;
  const accountId = '001000000000001';
  const items = normalizeChecklistRows([{
    Id: 'checklist-1', KPH_Account__c: accountId, KPH_Checklist_Function__c: 'Medical',
    KPH_Checklist_Item__c: 'Education', KPH_Accountable__c: 'MSL',
    KPH_Due_Date__c: { value: '2027-04-03T11:00:00.000Z', display: '04/04/2027' },
  }], accountId);
  const data = { accountId, planId: 'plan-1', items, access: { canEditStatus: true, canEditComments: true } };
  const html = renderToStaticMarkup(React.createElement(Page, { data }));
  assert.doesNotMatch(html, /Read-only\./);
  assert.match(html, /class="medical-checklist-date"[^>]*><span[^>]*>Due Date<\/span>04-04-2027<\/td>/);
  assert.ok(html.includes(`data-checklist-build="${CHECKLIST_DATE_BUILD}"`));
  const dateNotice = 'CRM did not return the due date for some checklist items.';
  const unavailable = renderToStaticMarkup(React.createElement(Page, {
    data: { ...data, dateNotice, items: [{ ...items[0], dueDate: null, dueDateStatus: 'unavailable' }] },
  }));
  assert.ok(unavailable.includes(dateNotice));
  assert.match(unavailable, /class="medical-checklist-date"[^>]*><span[^>]*>Due Date<\/span>Not provided<\/td>/);
  const denied = renderToStaticMarkup(React.createElement(Page, {
    data: { ...data, access: { canEditStatus: false, canEditComments: false } },
  }));
  assert.match(denied, /Read-only\. CRM permissions do not allow editing this checklist\./);
  assert.match(denied, /<select[^>]*disabled=""/);
  assert.match(denied, /<textarea[^>]*disabled=""/);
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
