import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import TableSortButton from '@/components/TableSortButton';
import { nextTableSort } from '@/lib/helper/tableSort';
import { recordIdMatches } from '@/lib/helper/utils';
import { CHECKLIST_DATE_BUILD, CHECKLIST_STATUSES, COMMENT_LIMIT, checklistDateLabel, createChecklistEditor, sortChecklistRows } from '@/lib/postLaunchChecklist';
import { savePostLaunchChecklistItem } from '@/lib/dataservice/accountPlan/postCallExecution';
import './PostCallExecution.css';

const COLUMNS = [
  { key: 'description', label: 'Checklist Item' },
  { key: 'accountable', label: 'Accountable' },
  { key: 'dueDate', label: 'Due Date' },
  { key: 'status', label: 'Status' },
  { key: 'comments', label: 'Comments' },
];

function SaveFeedback({ id, field, edit, onRetry, disabled }) {
  const error = edit[`${field}Error`];
  if (!error && !edit[`${field}Pending`] && !edit[`${field}Feedback`]) return <span id={id} />;
  return (
    <div id={id} className={`medical-checklist-feedback${error ? ' has-error' : ''}`}>
      {error ? <span role="alert">{error}{' '}
        {!disabled && <button type="button" onClick={onRetry}>Retry</button>}
      </span> : <span role="status" aria-live="polite">
        {edit[`${field}Pending`] ? 'Saving…' : edit[`${field}Feedback`] || ''}
      </span>}
    </div>
  );
}

export default function PostCallExecution({ data, sessions, onItemSaved }) {
  const localSessions = useRef(new Map());
  const sessionMap = sessions || localSessions.current;
  const accountKey = data.accountId;
  let session = [...sessionMap.entries()].find(([key]) => recordIdMatches(key, accountKey))?.[1];
  if (!session) {
    session = createChecklistEditor({
      rows: data.items,
      save: (id, patch) => savePostLaunchChecklistItem({ id, accountId: data.accountId, planId: data.planId }, patch),
      onSaved: (patch) => onItemSaved?.(data.accountId, patch),
    });
    sessionMap.set(accountKey, session);
  }
  const { rows, edits } = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [sort, setSort] = useState({ key: 'dueDate', direction: 'asc' });
  const orderedRows = useMemo(() => sortChecklistRows(rows, sort), [rows, sort]);
  const access = data.access || {};
  const readOnly = !access.canEditStatus && !access.canEditComments;

  useEffect(() => { session.hydrate(data.items); }, [session, data.items]);
  useEffect(() => {
    session.configure(
      (id, patch) => savePostLaunchChecklistItem({ id, accountId: data.accountId, planId: data.planId }, patch),
      (patch) => onItemSaved?.(data.accountId, patch),
    );
  }, [session, data.accountId, data.planId, onItemSaved]);

  return (
    <section className="page medical-checklist-page" aria-labelledby="medical-checklist-title" data-checklist-build={CHECKLIST_DATE_BUILD}>
      <h1 id="medical-checklist-title">Medical Post Launch Checklist</h1>
      {data.dateNotice && <p className="medical-checklist-notice" role="status">{data.dateNotice}</p>}
      {readOnly && <p className="medical-checklist-notice" role="status">
        Read-only. CRM permissions do not allow editing this checklist. Contact your CRM administrator to request access.
      </p>}
      {!readOnly && (!access.canEditStatus || !access.canEditComments) && <p className="medical-checklist-notice" role="status">
        Your CRM permissions allow editing {access.canEditStatus ? 'status only' : 'comments only'}.
      </p>}
      {rows.length === 0 ? <div className="medical-checklist-empty" role="status">
        No Medical post-launch checklist items are available for this Account.
      </div> : <div className="medical-checklist-container">
        <table className="medical-checklist-table" role="table" aria-label="Medical post-launch checklist">
          <colgroup>{COLUMNS.map((column) => <col key={column.key} className={`medical-checklist-col-${column.key}`} />)}</colgroup>
          <thead><tr>{COLUMNS.map((column) => <th key={column.key} scope="col"
            aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
            <TableSortButton column={column} sort={sort} onSort={(key) => setSort((current) => nextTableSort(current, key))}
              className="medical-checklist-sort" />
          </th>)}</tr></thead>
          <tbody>{orderedRows.map((row, index) => {
            const edit = edits[row.id] || {};
            const status = edit.statusValue ?? row.status;
            const draft = edit.draft ?? row.comments;
            const statusDisabled = !access.canEditStatus || edit.accessDenied;
            const commentsDisabled = !access.canEditComments || edit.accessDenied;
            const statusFeedback = `medical-checklist-status-${index}`;
            const commentsFeedback = `medical-checklist-comments-${index}`;
            return <tr key={row.id}>
              <td className="medical-checklist-description"><span className="medical-checklist-label">Checklist Item</span><strong>{row.description}</strong></td>
              <td className="medical-checklist-accountable"><span className="medical-checklist-label">Accountable</span>{row.accountable || 'Not provided'}</td>
              <td className="medical-checklist-date"><span className="medical-checklist-label">Due Date</span>{checklistDateLabel(row.dueDate)}</td>
              <td className="medical-checklist-status"><span className="medical-checklist-label">Status</span>
                <select className={status === 'Completed' ? 'is-completed' : ''} value={status}
                  aria-label={`Status for ${row.description}`} aria-describedby={statusFeedback}
                  disabled={statusDisabled || edit.statusPending || false}
                  onChange={(event) => session.saveStatus(row.id, event.target.value)}>
                  {CHECKLIST_STATUSES.map((option) => <option key={option}>{option}</option>)}
                </select>
                <SaveFeedback id={statusFeedback} field="status" edit={edit} disabled={statusDisabled || edit.statusPending}
                  onRetry={() => session.saveStatus(row.id, edit.statusAttempt)} />
              </td>
              <td className="medical-checklist-comments"><span className="medical-checklist-label">Comments</span>
                <textarea value={draft} placeholder="Add comments" maxLength={COMMENT_LIMIT}
                  aria-label={`Comments for ${row.description}`} aria-describedby={commentsFeedback}
                  aria-invalid={Boolean(edit.commentsError)}
                  disabled={commentsDisabled || edit.commentsPending || false}
                  onChange={(event) => session.setDraft(row.id, event.target.value)}
                  onBlur={() => { if (!commentsDisabled) session.saveComments(row.id); }} />
                <div className="medical-checklist-comment-meta">
                  <SaveFeedback id={commentsFeedback} field="comments" edit={edit} disabled={commentsDisabled || edit.commentsPending}
                    onRetry={() => session.saveComments(row.id)} />
                  {draft.length >= 200 && <small>{draft.length}/{COMMENT_LIMIT}</small>}
                </div>
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </section>
  );
}
