import { buildIdMatchWhere, getObjectMetadata, runQuery, toCanonicalSalesforceId, unwrapAll, updateRecord } from '@/lib/dataservice/query';
import { requireCurrentAccountPlanId, resolveShellContextForPlanId } from '@/lib/dataservice/accountPlan/shared';
import { recordIdMatches, normalizeCrmBoolean } from '@/lib/helper/utils';
import { CHECKLIST_STATUSES, COMMENT_LIMIT, normalizeChecklistRows, sortChecklistRows } from '@/lib/postLaunchChecklist';

export const CHECKLIST_OBJECT = 'KPH_Post_Launch_Checklist_Item__c';
const FIELDS = ['Id', 'KPH_Checklist_Function__c', 'KPH_Checklist_Item__c', 'KPH_Accountable__c',
  'KPH_Due_Date__c', 'KPH_Status__c', 'KPH_Comments__c', 'KPH_Account__c'];
const queues = new Map();
const changes = new Map();
let revision = 0;
const identity = (value) => toCanonicalSalesforceId(value)?.slice(0, 15) || String(value || '').trim();
const accessError = (message) => Object.assign(new Error(message), { code: 'CHECKLIST_ACCESS_DENIED' });
const fieldNames = { status: 'KPH_Status__c', comments: 'KPH_Comments__c' };

const metadataObject = (value, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 5) return null;
  if (value[CHECKLIST_OBJECT]) return metadataObject(value[CHECKLIST_OBJECT], depth + 1);
  if (value.fields) return value;
  for (const key of ['data', 'response']) {
    const nested = metadataObject(value[key], depth + 1);
    if (nested) return nested;
  }
  return value;
};

const permissionFlag = (object, names) => {
  for (const name of names) {
    if (object?.[name] !== undefined) {
      const raw = object[name]?.value ?? object[name];
      const flag = normalizeCrmBoolean(raw);
      if (flag === true || flag === false) return flag;
    }
  }
  return null;
};

export const checklistAccess = (raw) => {
  const metadata = metadataObject(raw);
  const readable = permissionFlag(metadata, ['readable', 'accessible', 'isAccessible']);
  const objectEditable = permissionFlag(metadata, ['updateable', 'updatable', 'isUpdateable']);
  const fields = metadata?.fields;
  const field = (name) => Array.isArray(fields)
    ? fields.find((item) => item && (item.name || item.apiName) === name) : fields?.[name];
  // Veeva getObjectMetadata documents readable fields and their types, not
  // edit permission flags. Missing flags must not lock an otherwise readable
  // checklist. Honor explicit denials when supplied; CRM authorizes each save.
  const allowed = (name) => readable !== false && objectEditable !== false &&
    permissionFlag(field(name), ['readable', 'accessible', 'isAccessible']) !== false &&
    permissionFlag(field(name), ['updateable', 'updatable', 'isUpdateable']) !== false;
  return { readable, canEditStatus: allowed(fieldNames.status), canEditComments: allowed(fieldNames.comments) };
};

const scopedWhere = (accountId) => {
  if (!String(accountId || '').trim()) throw new Error('Account context is missing. Reopen the Account Plan and retry.');
  return `${buildIdMatchWhere('KPH_Account__c', accountId)} AND KPH_Checklist_Function__c = 'Medical'`;
};

export const fetchMedicalChecklist = async (accountId) => {
  const where = scopedWhere(accountId);
  // Wait for writes already started before refreshing; overlay writes that
  // finish during the read so a stale read cannot undo the session cache.
  await Promise.all([...queues.values()].filter((entry) => recordIdMatches(entry.accountId, accountId))
    .map((entry) => entry.promise.catch(() => {})));
  const startedAt = revision;
  const records = unwrapAll(await runQuery({ object: CHECKLIST_OBJECT, fields: FIELDS, where }, { strict: true }));
  return sortChecklistRows(normalizeChecklistRows(records, accountId).map((row) => {
    const patches = changes.get(`${identity(accountId)}:${identity(row.id)}`) || {};
    const latest = Object.fromEntries(Object.entries(patches)
      .filter(([, change]) => change.revision > startedAt).map(([key, change]) => [key, change.value]));
    return { ...row, ...latest };
  }));
};

export const loadPostCallExecution = async () => {
  const context = await resolveShellContextForPlanId(await requireCurrentAccountPlanId());
  const accountId = context.plan?.accountId || context.account?.id;
  scopedWhere(accountId);
  const [items, metadata] = await Promise.all([fetchMedicalChecklist(accountId), getObjectMetadata(CHECKLIST_OBJECT)]);
  const access = checklistAccess(metadata);
  if (access.readable === false) throw accessError('Access to the Medical checklist was denied. Contact your CRM administrator.');
  return { ...context, accountId, items, access };
};

const editableFields = (patch) => {
  if (!patch || !Object.keys(patch).length || Object.keys(patch).some((key) => !Object.prototype.hasOwnProperty.call(fieldNames, key))) {
    throw new Error('Provide only changed status or comments.');
  }
  if ('status' in patch && !CHECKLIST_STATUSES.includes(patch.status)) throw new Error('Unsupported checklist status.');
  if ('comments' in patch && (typeof patch.comments !== 'string' || patch.comments.length > COMMENT_LIMIT)) {
    throw new Error(`Comments must contain at most ${COMMENT_LIMIT} characters.`);
  }
  return { ...patch };
};

const verifyWriteResponse = (response) => {
  const verify = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 5) return;
    if (Array.isArray(value)) return value.forEach((item) => verify(item, depth + 1));
    if (value.success === false || value.success === 'false' || value.error || value.errorMessage || value.errors?.length) {
      throw new Error(value.message || value.errorMessage || value.error?.message || 'CRM rejected the checklist update.');
    }
    for (const key of ['data', 'response', 'results']) verify(value[key], depth + 1);
  };
  verify(response);
};

export const savePostLaunchChecklistItem = (context, requestedPatch) => {
  let patch;
  try {
    if (!context?.id || typeof context.id !== 'string' || !context.id.trim()) throw new Error('Missing checklist record identifier.');
    scopedWhere(context.accountId);
    if (!context.planId) throw new Error('Missing Account Plan context. Reopen the plan and retry.');
    patch = editableFields(requestedPatch);
  } catch (error) { return Promise.reject(error); }
  const key = `${identity(context.accountId)}:${identity(context.id)}`;
  const previous = queues.get(key)?.promise || Promise.resolve();
  const promise = previous.catch(() => {}).then(async () => {
    const shell = await resolveShellContextForPlanId(context.planId);
    if (!recordIdMatches(shell.plan?.accountId || shell.account?.id, context.accountId)) {
      throw new Error('The selected plan belongs to a different Account. Reopen the checklist.');
    }
    const [records, metadata] = await Promise.all([
      runQuery({ object: CHECKLIST_OBJECT, fields: FIELDS,
        where: `${scopedWhere(context.accountId)} AND ${buildIdMatchWhere('Id', context.id)}` }, { strict: true }),
      getObjectMetadata(CHECKLIST_OBJECT),
    ]);
    const row = normalizeChecklistRows(unwrapAll(records), context.accountId).find((item) => recordIdMatches(item.id, context.id));
    if (!row) throw accessError('This Medical checklist record is unavailable or access was denied. Reload the checklist or contact your CRM administrator.');
    const access = checklistAccess(metadata);
    if (('status' in patch && !access.canEditStatus) || ('comments' in patch && !access.canEditComments)) {
      throw accessError('CRM denied edit access to the requested checklist field. Contact your CRM administrator.');
    }
    const changed = Object.fromEntries(Object.entries(patch).filter(([field, value]) => row[field] !== value));
    if (!Object.keys(changed).length) return { id: context.id, ...patch };
    const fields = Object.fromEntries(Object.entries(changed).map(([field, value]) => [fieldNames[field], value]));
    try {
      verifyWriteResponse(await updateRecord(CHECKLIST_OBJECT, context.id, fields));
    } catch (error) {
      const message = error?.message || error?.errorMessage || String(error || 'Unable to save the checklist.');
      if (/INSUFFICIENT_ACCESS|INVALID_FIELD_FOR_INSERT_UPDATE|access.*denied|permission|not.*updat[ea]ble/i.test(message)) {
        throw accessError('CRM denied edit access to this record. Contact your CRM administrator and reload the checklist.');
      }
      throw new Error(message);
    }
    revision += 1;
    const prior = changes.get(key) || {};
    changes.set(key, { ...prior, ...Object.fromEntries(Object.entries(changed).map(([field, value]) => [field, { value, revision }])) });
    return { id: context.id, ...changed };
  });
  queues.set(key, { accountId: context.accountId, promise });
  const cleanup = () => { if (queues.get(key)?.promise === promise) queues.delete(key); };
  promise.then(cleanup, cleanup);
  return promise;
};
