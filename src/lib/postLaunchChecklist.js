import { compareTableSortValues, stableSortRows } from './helper/tableSort.js';
import { formatDateLabel, recordIdMatches } from './helper/utils.js';

export const CHECKLIST_STATUSES = ['Not Started', 'Completed'];
export const COMMENT_LIMIT = 255;
export const CHECKLIST_DATE_BUILD = 'medical-checklist-20261217-v5';

const CALENDAR_DATE = /^\d{4}-\d{1,2}-\d{1,2}$/;
const MONTH_FIRST_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const CRM_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i;

// Validate the calendar date before using the shared date-only formatter.
// In particular, never let UTC parsing move a CRM date to the previous day.
export const checklistDate = (value, depth = 0) => {
  if (value == null || depth > 8) return null;
  // Use the Date brand and native getters so iframe-supplied dates work too.
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (Number.isNaN(Date.prototype.getTime.call(value))) return null;
    value = [Date.prototype.getFullYear.call(value), Date.prototype.getMonth.call(value) + 1,
      Date.prototype.getDate.call(value)]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
  }
  if (typeof value === 'object') {
    // Keep Veeva's date-only display when JSON serialization has converted
    // .value to a UTC timestamp, potentially on a different calendar day.
    const display = typeof value.display === 'string' ? value.display.trim() : '';
    if (CALENDAR_DATE.test(display) || MONTH_FIRST_DATE.test(display)) {
      const date = checklistDate(display, depth + 1);
      if (date) return date;
    }
    return checklistDate(value.value, depth + 1) || checklistDate(value.display, depth + 1);
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const parts = text.match(CRM_DATE);
  const monthFirst = text.match(MONTH_FIRST_DATE);
  if (!parts && !monthFirst) return null;
  // This CRM field is a Date. A serialized time must not move its calendar day.
  // The working Account Plan also accepts MM/DD/YYYY. Parse that format
  // explicitly so invalid dates cannot roll over through new Date(string).
  const [year, month, day] = (parts ? parts.slice(1, 4)
    : [monthFirst[3], monthFirst[1], monthFirst[2]]).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? [year, month, day].map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-')
    : null;
};

export const checklistDateLabel = (value) =>
  formatDateLabel(checklistDate(value), 'Not provided').replaceAll('/', '-');

const hasDateValue = (value, depth = 0) => {
  if (value == null || (typeof value === 'string' && !value.trim())) return false;
  if (depth > 8) return true;
  if (typeof value === 'object' && ('value' in value || 'display' in value)) {
    return hasDateValue(value.value, depth + 1) || hasDateValue(value.display, depth + 1);
  }
  return true;
};

export const normalizeChecklistRows = (records, accountId) => records
  .filter((row) => row && row.KPH_Checklist_Function__c === 'Medical' &&
    recordIdMatches(row.KPH_Account__c, accountId) &&
    typeof row.Id === 'string' && row.Id.trim() &&
    typeof row.KPH_Checklist_Item__c === 'string' && row.KPH_Checklist_Item__c.trim())
  .map((row) => {
    const dueDate = checklistDate(row.KPH_Due_Date__c);
    return {
      id: row.Id,
      accountId: row.KPH_Account__c,
      description: row.KPH_Checklist_Item__c.trim(),
      accountable: typeof row.KPH_Accountable__c === 'string' ? row.KPH_Accountable__c.trim() : '',
      dueDate,
      dueDateStatus: dueDate ? 'available' : row.KPH_Due_Date__c === undefined ? 'unavailable'
        : hasDateValue(row.KPH_Due_Date__c) ? 'unrecognized' : 'missing',
      status: CHECKLIST_STATUSES.includes(row.KPH_Status__c) ? row.KPH_Status__c : 'Not Started',
      comments: typeof row.KPH_Comments__c === 'string' ? row.KPH_Comments__c : '',
    };
  });

export const sortChecklistRows = (rows, sort = { key: 'dueDate', direction: 'asc' }) => {
  const initial = [...rows].sort((a, b) =>
    compareTableSortValues(a.dueDate, b.dueDate) || compareTableSortValues(a.description, b.description));
  return stableSortRows(initial, sort, (row, key) => row[key] || null);
};

// This editor survives page navigation in the account-plan workspace. Drafts
// are distinct from persisted values, so a failed save cannot look successful.
export const createChecklistEditor = ({ rows, save, onSaved }) => {
  let snapshot = { rows, edits: {} };
  let write = save;
  let notifySaved = onSaved;
  const listeners = new Set();
  const emit = (next) => { snapshot = next; listeners.forEach((fn) => fn()); };
  const edit = (id, patch) => emit({ ...snapshot, edits: {
    ...snapshot.edits, [id]: { ...snapshot.edits[id], ...patch },
  } });
  const rowFor = (id) => snapshot.rows.find((row) => row.id === id);
  const pending = new Map();

  const saveField = (id, field, value) => {
    const row = rowFor(id);
    if (!row || snapshot.edits[id]?.[`${field}Pending`]) return Promise.resolve();
    if (row[field] === value) return Promise.resolve();
    edit(id, { [`${field}Pending`]: true, [`${field}Error`]: '', [`${field}Feedback`]: '',
      ...(field === 'status' ? { statusAttempt: value, statusValue: value } : {}) });
    const request = Promise.resolve().then(() => write(id, { [field]: value }))
      .then((patch) => {
        // Merge the changed field only, never an older record snapshot.
        emit({ ...snapshot, rows: snapshot.rows.map((current) => current.id === id ? { ...current, ...patch } : current) });
        edit(id, { [`${field}Pending`]: false, [`${field}Feedback`]: 'Saved',
          ...(field === 'status' ? { statusValue: undefined } : {}) });
        notifySaved?.(patch);
      })
      .catch((error) => edit(id, { [`${field}Pending`]: false,
        [`${field}Error`]: `${error?.message || 'Unable to save.'}${error?.code === 'CHECKLIST_ACCESS_DENIED' ? '' : ' Please retry.'}`,
        ...(field === 'status' ? { statusValue: undefined } : {}),
        ...(error?.code === 'CHECKLIST_ACCESS_DENIED' ? { accessDenied: true } : {}),
      }))
      .finally(() => pending.delete(`${id}:${field}`));
    pending.set(`${id}:${field}`, request);
    return request;
  };

  return {
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    getSnapshot: () => snapshot,
    configure: (nextSave, nextOnSaved) => { write = nextSave; notifySaved = nextOnSaved; },
    hydrate: (nextRows) => emit({ ...snapshot, rows: nextRows }),
    setDraft: (id, value) => edit(id, { draft: value, commentsFeedback: '' }),
    saveStatus: (id, value) => saveField(id, 'status', value),
    saveComments: (id) => saveField(id, 'comments', snapshot.edits[id]?.draft ?? rowFor(id)?.comments ?? ''),
    hasUnsavedWork: () => pending.size > 0 || snapshot.rows.some((row) =>
      snapshot.edits[row.id]?.draft !== undefined && snapshot.edits[row.id].draft !== row.comments),
  };
};
