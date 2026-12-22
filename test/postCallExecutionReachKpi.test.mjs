// Checklist service coverage. This Medical feature has no reach/KPI loader.
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { createChecklistEditor } from '../src/lib/postLaunchChecklist.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const accountId = '001000000000001';
const id = 'a0L000000000001';
const planId = 'a0X000000000001';
const metadata = { data: { readable: true, updateable: true, fields: [
  { name: 'KPH_Status__c', updateable: true }, { name: 'KPH_Comments__c', updateable: true },
] } };
const readableMetadata = { data: { fields: [
  { name: 'KPH_Status__c', dataType: 'picklist', readable: true },
  { name: 'KPH_Comments__c', dataType: 'string', readable: true },
] } };
const record = (overrides = {}) => ({ Id: id, KPH_Account__c: accountId,
  KPH_Checklist_Function__c: 'Medical', KPH_Checklist_Item__c: 'Education',
  KPH_Accountable__c: 'MSL', KPH_Due_Date__c: '2027-04-04',
  KPH_Status__c: 'Not Started', KPH_Comments__c: '', ...overrides });
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));

const bundle = await build({
  entryPoints: [`${root}src/lib/dataservice/accountPlan/postCallExecution.js`],
  alias: { '@': `${root}src` }, bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'crm-harness', setup(builder) {
    builder.onResolve({ filter: /@\/lib\/dataservice\/accountPlan\/shared$/ }, () => ({ path: 'shell', namespace: 'harness' }));
    builder.onResolve({ filter: /@\/lib\/dataservice\/client$/ }, () => ({ path: 'client', namespace: 'harness' }));
    builder.onLoad({ filter: /.*/, namespace: 'harness' }, ({ path }) => ({ contents: path === 'shell' ? `
      export const requireCurrentAccountPlanId = async () => globalThis.__checklistHarness.planId;
      export const resolveShellContextForPlanId = async () => globalThis.__checklistHarness.context;
    ` : `
      const h = () => globalThis.__checklistHarness;
      export const isOnline = () => false;
      export const ds = {
        runQuery(params) { return h().query(params); },
        getObjectMetadata() { return Promise.resolve(h().metadata); },
        updateRecord(params) { return h().update(params); },
      };
      export const crmReadDs = ds;
      export const crmCreateDs = ds;
      export const crmUpdateDs = ds;
    ` }));
  } }],
});

const setup = async (rows = [record()]) => {
  const h = {
    planId, context: { planId, plan: { id: planId, accountId }, account: { id: accountId } },
    metadata: structuredClone(metadata), rows: structuredClone(rows), queries: [], writes: [],
    async query(params) { this.queries.push(params); return { data: structuredClone(this.rows) }; },
    async update(params) {
      this.writes.push(params);
      const result = this.writeHandler ? await this.writeHandler(params) : { success: true };
      if (result?.success !== false) this.rows = this.rows.map((row) => row.Id === params.id ? { ...row, ...params.fields } : row);
      return result;
    },
  };
  globalThis.__checklistHarness = h;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}#${Math.random()}`);
  return { h, mod, save: (patch, recordId = id) => mod.savePostLaunchChecklistItem({ id: recordId, accountId, planId }, patch) };
};

test('loads all valid Medical rows for the Account with strict query and defensive response filtering', async () => {
  const valid = Array.from({ length: 6 }, (_, i) => record({ Id: `row-${i}`, KPH_Checklist_Item__c: `Task ${i}` }));
  const { h, mod } = await setup([...valid,
    record({ Id: 'commercial', KPH_Checklist_Function__c: 'Commercial' }),
    record({ Id: 'other', KPH_Account__c: '001000000000002' }),
    record({ Id: '' }), record({ Id: 'blank', KPH_Checklist_Item__c: '  ' }),
  ]);
  const data = await mod.loadPostCallExecution();
  assert.equal(data.items.length, 6);
  assert.equal(data.access.canEditStatus, true);
  assert.equal(h.queries.length, 1);
  assert.match(h.queries[0].where, /KPH_Account__c = '001000000000001'/);
  assert.match(h.queries[0].where, /KPH_Checklist_Function__c = 'Medical'/);
  assert.doesNotMatch(h.queries[0].where, /Account_Plan/);
  assert.equal(h.queries[0].limit, undefined);
  assert.equal(h.queries[0].object, mod.CHECKLIST_OBJECT);
});

test('readable Veeva metadata permits edits when updateability flags are absent', async () => {
  const { h, mod, save } = await setup();
  h.metadata = structuredClone(readableMetadata);
  const data = await mod.loadPostCallExecution();
  assert.equal(data.access.canEditStatus, true);
  assert.equal(data.access.canEditComments, true);
  await save({ status: 'Completed' });
  await save({ comments: 'Education complete' });
  assert.deepEqual(h.writes.map((write) => write.fields), [
    { KPH_Status__c: 'Completed' }, { KPH_Comments__c: 'Education complete' },
  ]);
  const [saved] = await mod.fetchMedicalChecklist(accountId);
  assert.equal(saved.status, 'Completed');
  assert.equal(saved.comments, 'Education complete');
});

test('unavailable permission metadata defers authorization to the CRM save', async () => {
  const { h, mod, save } = await setup();
  h.metadata = null;
  const data = await mod.loadPostCallExecution();
  assert.equal(data.access.canEditStatus, true);
  assert.equal(data.access.canEditComments, true);
  await save({ comments: 'Saved through CRM authorization' });
  assert.equal(h.writes.length, 1);
  assert.equal(h.rows[0].KPH_Comments__c, 'Saved through CRM authorization');
});

test('explicit field denials still restrict only the affected controls and writes', async () => {
  const { h, mod, save } = await setup();
  h.metadata = structuredClone(readableMetadata);
  h.metadata.data.fields[0].updateable = false;
  let data = await mod.loadPostCallExecution();
  assert.equal(data.access.canEditStatus, false);
  assert.equal(data.access.canEditComments, true);
  await assert.rejects(save({ status: 'Completed' }), (error) => error.code === 'CHECKLIST_ACCESS_DENIED');
  assert.equal(h.writes.length, 0);
  await save({ comments: 'Comments remain editable' });
  h.metadata.data.fields[0].updateable = true;
  h.metadata.data.fields[1].isUpdateable = { value: 'false' };
  data = await mod.loadPostCallExecution();
  assert.equal(data.access.canEditStatus, true);
  assert.equal(data.access.canEditComments, false);
  await assert.rejects(save({ comments: 'Denied' }), (error) => error.code === 'CHECKLIST_ACCESS_DENIED');
  assert.equal(h.writes.length, 1);
  await save({ status: 'Completed' });
  h.metadata.data.fields[0].readable = false;
  data = await mod.loadPostCallExecution();
  assert.equal(data.access.canEditStatus, false);
  assert.equal(data.access.canEditComments, false);
  await assert.rejects(save({ status: 'Not Started' }), (error) => error.code === 'CHECKLIST_ACCESS_DENIED');
  assert.equal(h.writes.length, 2);
});

test('CRM permission rejection rolls back status and retains the comments draft without edit flags', async () => {
  const { h, mod, save } = await setup();
  h.metadata = structuredClone(readableMetadata);
  const data = await mod.loadPostCallExecution();
  const saved = [];
  const editor = createChecklistEditor({ rows: data.items,
    save: (_id, patch) => save(patch), onSaved: (patch) => saved.push(patch) });
  editor.setDraft(id, 'Keep this unsaved draft');
  h.writeHandler = async () => ({ success: false, message: 'INSUFFICIENT_ACCESS_OR_READONLY' });
  await editor.saveStatus(id, 'Completed');
  const snapshot = editor.getSnapshot();
  assert.equal(h.writes.length, 1);
  assert.equal(h.rows[0].KPH_Status__c, 'Not Started');
  assert.equal(snapshot.rows[0].status, 'Not Started');
  assert.equal(snapshot.edits[id].statusValue, undefined);
  assert.equal(snapshot.edits[id].draft, 'Keep this unsaved draft');
  assert.equal(snapshot.edits[id].accessDenied, true);
  assert.match(snapshot.edits[id].statusError, /CRM denied edit access/);
  assert.deepEqual(saved, []);
});

test('handles missing account, denied access, empty success and query failure separately', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { h, mod } = await setup([]);
  assert.deepEqual((await mod.loadPostCallExecution()).items, []);
  h.context = { planId, plan: {}, account: {} };
  await assert.rejects(mod.loadPostCallExecution(), /Account context is missing/);
  assert.equal(h.queries.length, 1);
  h.context = { planId, plan: {}, account: { id: accountId } };
  h.metadata = { data: { readable: false } };
  await assert.rejects(mod.loadPostCallExecution(), /Access.*denied/);
  h.metadata = metadata;
  h.query = async () => { throw new Error('CRM query unavailable'); };
  await assert.rejects(mod.loadPostCallExecution(), /CRM query unavailable/);
});

test('maps fallbacks, date-only values and equivalent 15/18-character Account identifiers', async () => {
  const { mod } = await setup([record({ KPH_Account__c: `${accountId}AAA`, KPH_Status__c: 'In Progress',
    KPH_Accountable__c: null, KPH_Due_Date__c: '2027-02-30' })]);
  const [row] = (await mod.loadPostCallExecution()).items;
  assert.equal(row.status, 'Not Started');
  assert.equal(row.accountable, '');
  assert.equal(row.dueDate, null);
});

test('loads native Veeva date cells alongside database date strings', async () => {
  const { mod } = await setup([
    record({ Id: 'native-date', KPH_Due_Date__c: {
      value: new Date(2027, 3, 4), display: '2027-4-4', dataType: 'date',
    } }),
    record({ Id: 'nested-date', KPH_Due_Date__c: {
      value: { value: new Date(2027, 3, 5), display: '2027-4-5' },
    } }),
    record({ Id: 'database-string', KPH_Due_Date__c: '2027-04-06' }),
    record({ Id: 'missing-date', KPH_Due_Date__c: null }),
  ]);
  const { items } = await mod.loadPostCallExecution();
  assert.deepEqual(items.map(({ id, dueDate }) => ({ id, dueDate })), [
    { id: 'native-date', dueDate: '2027-04-04' },
    { id: 'nested-date', dueDate: '2027-04-05' },
    { id: 'database-string', dueDate: '2027-04-06' },
    { id: 'missing-date', dueDate: null },
  ]);
});

test('keeps the original date cell until its display and serialized value have been read', async () => {
  const { mod } = await setup([
    record({ Id: 'serialized-date', KPH_Due_Date__c: {
      value: '2027-04-03T11:00:00.000Z', display: '2027-4-4', dataType: 'date',
    } }),
    record({ Id: 'display-date', KPH_Due_Date__c: { value: null, display: '2027-4-5' } }),
    record({ Id: 'iso-date', KPH_Due_Date__c: '2027-04-06T00:00:00.000Z' }),
  ]);
  const { items, dateNotice } = await mod.loadPostCallExecution();
  assert.deepEqual(items.map(({ id, dueDate }) => ({ id, dueDate })), [
    { id: 'serialized-date', dueDate: '2027-04-04' },
    { id: 'display-date', dueDate: '2027-04-05' },
    { id: 'iso-date', dueDate: '2027-04-06' },
  ]);
  assert.equal(dateNotice, null);
});

test('loads real bundled Veeva date responses before and after JSON serialization', async () => {
  const globals = { console, setTimeout, clearTimeout,
    location: { hostname: 'localhost' }, navigator: { platform: 'iPad' }, addEventListener() {} };
  globals.window = globals;
  const context = createContext(globals);
  runInContext(await readFile(new URL('../public/static/q.js', import.meta.url), 'utf8'), context);
  runInContext(await readFile(new URL('../public/static/MyInsightsLibrary.js', import.meta.url), 'utf8'), context);
  const object = 'KPH_Post_Launch_Checklist_Item__c';
  const fields = Object.keys(record()).map((name) => ({ name,
    dataType: name === 'KPH_Due_Date__c' ? 'date' : 'string' }));
  const runtime = globals.ds;
  runtime.getObjectLabels = async () => ({ [object]: [{ label: 'Checklist Item' }] });
  runtime.getObjectMetadata = async () => ({ data: { fields } });
  runtime.getFieldLabels = async () => fields.map(({ name }) => ({ name, display: name }));
  const { h, mod } = await setup();
  // The bundled library warns about month-first dates and deliberately leaves
  // the original string in .value/.display. The reference formatter accepts it.
  globals.console = { ...console, warn() {} };
  for (const [sourceDate, expected] of [
    ['2027-04-04', '2027-04-04'], ['04/04/2027', '2027-04-04'],
    ['4/4/2027', '2027-04-04'], ['04/24/2027', '2027-04-24'],
  ]) {
    runtime.queryRecord = async () => ({ [object]: [record({ KPH_Due_Date__c: sourceDate })] });
    const response = await runtime.runQuery({ object, fields: fields.map(({ name }) => name) });
    for (const returned of [response, JSON.parse(JSON.stringify(response))]) {
      h.query = async () => returned;
      const data = await mod.loadPostCallExecution();
      assert.equal(data.items[0].dueDate, expected, sourceDate);
      assert.equal(data.dateNotice, null);
    }
  }
});

test('distinguishes a blank CRM date from an omitted or unreadable date', async () => {
  const { h, mod } = await setup([record({ KPH_Due_Date__c: { value: null, display: '' } })]);
  let data = await mod.loadPostCallExecution();
  assert.equal(data.items[0].dueDate, null);
  assert.equal(data.items[0].dueDateStatus, 'missing');
  assert.equal(data.dateNotice, null);
  delete h.rows[0].KPH_Due_Date__c;
  data = await mod.loadPostCallExecution();
  assert.equal(data.items[0].dueDateStatus, 'unavailable');
  assert.match(data.dateNotice, /CRM did not return.*due date/i);
  h.rows[0].KPH_Due_Date__c = 'unsupported date';
  data = await mod.loadPostCallExecution();
  assert.equal(data.items[0].dueDateStatus, 'unrecognized');
  assert.match(data.dateNotice, /date format/i);
});

test('explains denied CRM Due Date access without hiding the checklist', async () => {
  const { h, mod } = await setup([record({ KPH_Due_Date__c: null })]);
  h.metadata.data.fields.push({ name: 'KPH_Due_Date__c', readable: false });
  const data = await mod.loadPostCallExecution();
  assert.equal(data.items.length, 1);
  assert.match(data.dateNotice, /access.*Due Date/i);
});

test('records date diagnostics only for valid checklist rows in the selected Account', async () => {
  const previousWindow = globalThis.window;
  globalThis.window = {};
  try {
    const cell = { value: '2027-04-03T11:00:00.000Z', display: '2027-4-4' };
    const { mod } = await setup([
      record({ KPH_Due_Date__c: cell }),
      record({ Id: 'other-account', KPH_Account__c: '001000000000002' }),
    ]);
    await mod.loadPostCallExecution();
    const diagnostic = window.__KAM_CHECKLIST_DATE_DIAGNOSTICS__;
    assert.equal(diagnostic.build, 'medical-checklist-20261217-v5');
    assert.equal(diagnostic.accountId, accountId);
    assert.deepEqual(diagnostic.rows, [{ recordId: id, rawDate: cell,
      normalizedDate: '2027-04-04', status: 'available' }]);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('resolved query errors and malformed bridge responses are errors rather than empty results', async () => {
  const { h, mod } = await setup();
  h.query = async () => ({ success: false, message: 'INSUFFICIENT_ACCESS' });
  await assert.rejects(mod.loadPostCallExecution(), /INSUFFICIENT_ACCESS/);
  h.query = async () => ({});
  await assert.rejects(mod.loadPostCallExecution(), /Query failed/);
});

test('rejects writes after an Account association changes and isolates other Account responses', async () => {
  const { h, save, mod } = await setup();
  h.context.plan.accountId = '001000000000002';
  await assert.rejects(save({ status: 'Completed' }), /different Account/);
  assert.equal(h.writes.length, 0);
  assert.deepEqual((await mod.loadPostCallExecution()).items, []);
  h.context.plan.accountId = accountId;
  assert.equal((await mod.loadPostCallExecution()).items.length, 1);
});

test('rejects invalid writes and explicit read-only permissions before mutation', async () => {
  const { h, mod, save } = await setup();
  for (const patch of [{}, { status: 'In Progress' }, { comments: 'a'.repeat(256) }, { comments: null }, { accountId: 'other' }, { toString: 'invalid' }]) {
    await assert.rejects(save(patch));
  }
  await assert.rejects(mod.savePostLaunchChecklistItem({ accountId, planId }, { status: 'Completed' }), /identifier/);
  assert.equal(h.queries.length, 0);
  assert.equal(h.writes.length, 0);
  h.metadata = { data: { readable: true, updateable: false } };
  await assert.rejects(save({ status: 'Completed' }), /edit access/);
  h.metadata = { data: { readable: false } };
  await assert.rejects(save({ comments: 'draft' }), /edit access/);
  h.metadata = metadata;
  h.rows[0].KPH_Checklist_Function__c = 'Commercial';
  await assert.rejects(save({ status: 'Completed' }), /unavailable|denied/);
  assert.equal(h.writes.length, 0);
});

test('sends only changed editable fields and supports clearing, multiline and 255-character comments', async () => {
  const { h, save } = await setup();
  await save({ comments: '' });
  assert.equal(h.writes.length, 0);
  await save({ comments: 'First line\nSecond line' });
  assert.deepEqual(h.writes[0].fields, { KPH_Comments__c: 'First line\nSecond line' });
  await save({ comments: 'x'.repeat(255) });
  await save({ comments: '' });
  await save({ status: 'Completed' });
  assert.deepEqual(h.writes.at(-1).fields, { KPH_Status__c: 'Completed' });
  assert.equal(h.rows[0].KPH_Comments__c, '');
});

test('serializes the same record, permits independent rows, and preserves both fields', async () => {
  const secondId = 'a0L000000000002';
  const { h, save } = await setup([record(), record({ Id: secondId })]);
  const gate = deferred();
  h.writeHandler = (params) => params.id === id && params.fields.KPH_Status__c ? gate.promise : Promise.resolve({ success: true });
  const status = save({ status: 'Completed' });
  const comments = save({ comments: 'Post-activation education provided' });
  const independent = save({ comments: 'Independent row' }, secondId);
  await independent;
  assert.equal(h.writes.length, 2);
  assert.ok(h.writes.some((write) => write.id === secondId));
  gate.resolve({ success: true });
  await Promise.all([status, comments]);
  assert.equal(h.rows[0].KPH_Status__c, 'Completed');
  assert.equal(h.rows[0].KPH_Comments__c, 'Post-activation education provided');
});

test('rejected and resolved CRM errors never report a successful patch; a failed write does not poison its queue', async () => {
  const { h, save } = await setup();
  h.writeHandler = async () => ({ success: false, message: 'Sync unavailable' });
  await assert.rejects(save({ status: 'Completed' }), /Sync unavailable/);
  h.writeHandler = async () => { throw new Error('INSUFFICIENT_ACCESS'); };
  await assert.rejects(save({ comments: 'draft' }), (error) => error.code === 'CHECKLIST_ACCESS_DENIED');
  h.writeHandler = null;
  await save({ comments: 'Retry succeeded' });
  assert.equal(h.rows[0].KPH_Comments__c, 'Retry succeeded');
});

test('a refresh response started before a save cannot overwrite the saved field', async () => {
  const { h, mod, save } = await setup();
  const gate = deferred();
  const stale = structuredClone(h.rows);
  const query = h.query;
  h.query = function(params) {
    if (!params.where.includes(' AND (Id =')) return gate.promise;
    return query.call(this, params);
  };
  const refresh = mod.fetchMedicalChecklist(accountId);
  await tick();
  await save({ status: 'Completed' });
  gate.resolve({ data: stale });
  assert.equal((await refresh)[0].status, 'Completed');
});
