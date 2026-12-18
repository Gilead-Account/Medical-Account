# Medical Post Launch Checklist implementation

Implemented against the [supplied PRD v2.0](Medical_Post_Launch_Checklist_PRD.md)
on the GitLab repository's `Final` branch, starting at `f9ba1b4`. The referenced
mixed-function checklist files did not exist in this checkout, so this adds a
Medical checklist to the existing account-plan shell.

## Delivered behavior

- Sidebar/page name: **Medical Post Launch Checklist**. The internal page key
  remains `post-call-execution`. The checklist is the last navigation item,
  directly below **Team Members**, matching the requested sidebar position.
  The existing Medical navigation labels, destinations, and styling are retained.
  There is no function selector, function count,
  Commercial checklist, dashboard, or resource panel on this page.
- Live reads require the selected plan's Account plus the exact Medical
  discriminator. Returned records are checked again for Account, function,
  identifier, and usable description. There is no five-record cap.
- Five sortable columns, due-date/alphabetical default ordering, missing dates
  last, date-only MM-DD-YYYY display formatting, and missing-value fallbacks.
- Due-date normalization accepts CRM date strings (both `YYYY-MM-DD` and
  `MM/DD/YYYY`, including unpadded month/day values), serialized ISO timestamps,
  native `Date` objects (including objects from another frame), and nested
  Veeva date cells. The checklist reader preserves the original date cell
  until its date-only display has been checked; generic unwrapping would
  discard that display. Native dates use their local calendar parts, and
  serialized dates preserve the CRM calendar date without UTC conversion.
- Blank dates display “Not provided.” A notice explains dates omitted by CRM,
  explicit denial of Due Date field access, or an unreadable nonblank value.
  The current build is identifiable by `data-checklist-build` on the page
  section. Support can inspect `window.__KAM_CHECKLIST_DATE_DIAGNOSTICS__`
  for the selected Account's record IDs, raw date cells, normalization status,
  and normalized dates; descriptions and comments are excluded.
- The [working Account Plan source comparison](medical-post-launch-date-reference-comparison.md)
  documents the month-first date support brought into this reader. The Medical
  checklist continues to read `KPH_Due_Date__c` on its own checklist object.
- Native two-option status select; vertically resizable, 255-character comments
  saved on blur. Unchanged values do not cause writes; clearing comments saves
  an empty string. Updates contain only changed editable CRM fields.
- Per-record write queues permit independent rows to save concurrently. Field
  patches update UI/cache without replacing newer values. Refreshes wait for
  existing writes and merge writes that finish while the read is pending.
- Failed status saves roll back the status alone. Failed comments keep their
  draft and retry on blur or through Retry. Drafts remain in memory per Account
  across sidebar navigation and plan changes; unloading with unsaved/pending
  work prompts the browser's leave-page confirmation where supported.
- Labeled task cards at 1100px and below; Accountable/Due Date share a row in
  landscape above 600px. Portrait/mobile cards use separate labeled rows.
- Local mock data uses the five exact reference descriptions, MSL accountability,
  and 04/04/2027 dates. Mock checklist persistence belongs to the Account across
  plans for that Account. Live builds exclude the reference fixture data.

## Changed source and test files

| File | Purpose |
| --- | --- |
| `src/pages/PostCallExecution/index.jsx` | Checklist, inline controls, save feedback, accessibility, session/draft integration |
| `src/pages/PostCallExecution/PostCallExecution.css` | Reference table styling, responsive cards, focus and touch controls |
| `src/lib/postLaunchChecklist.js` | Row normalization, date validation, shared sorting, editor/draft state |
| `src/lib/dataservice/accountPlan/postCallExecution.js` | Account/Medical query, permission checks, validation, serialized updates, stale-read protection |
| `src/lib/dataservice/query.js` | Opt-in strict reads distinguish resolved bridge errors from empty success |
| `src/App.jsx` | Navigation, loader/cache integration, account-scoped patch merging, draft lifecycle |
| `src/components/Sidebar.jsx` | Checklist navigation icon using the existing icon system |
| `src/lib/mockData/fixtures.js` | Five Medical reference records |
| `src/lib/mockData/mockAdapter.js` | Mock edit metadata and Account-owned checklist storage |
| `test/postCallExecutionTab.test.mjs` | Sorting, dates, failed drafts, rollback, feedback, and Medical-only UI checks |
| `test/postCallExecutionReachKpi.test.mjs` | Checklist-only service tests; no reach/KPI dependency |
| `test/navigationResponsiveness.test.mjs` | Updated navigation expectation for the added page |

`package.json` adds `test:checklist`; `.gitignore` excludes local dependencies.
README and these notes document the feature. `dist/` contains the rebuilt live
HTML and MyInsights ZIPs.

## Validation performed

| Check | Result |
| --- | --- |
| `npm run test:checklist` | **29 passed, 0 failed** |
| `node --test test/*.test.mjs` | **396 passed, 32 failed** (428 total) |
| Untouched `f9ba1b4` comparison | **381 passed, the same 32 failed** (413 total); no additional failures |
| `npm run build` | Passed; live single-file HTML and ZIP packaging completed |
| ZIP integrity | Passed CRC, sole `index.html` entry, exact match to built HTML, two embedded Veeva runtime scripts, no reference mock records |
| Chrome desktop/tablet/mobile | Passed at 1440×1000, 1194×834, 1024×768, 820×1180, and 390×844; no page horizontal overflow |
| Local editing flows | Passed rapid comment/status saves, unchanged no-write, failure/rollback/retry, retained drafts, navigation, reload, clearing, 255-character comments, and sorting |
| Local access/error states | Passed read-only, empty, denied access, failed query, and missing Account context |
| Emulated coarse touch | Passed: 44px status, 16px text, comment height at least 64px |

The 32 existing failures concern unrelated Account Profile/Insights/Network
surfaces, stale source assertions, and files absent from the repository. They
were reproduced using the original source in a separate temporary directory.
The [test comparison](medical-post-launch-validation/test-results.json) records
the unchanged failure names. Browser evidence uses the mock adapter and
temporary Playwright tooling with the installed Chrome browser.

Screenshots: [desktop](medical-post-launch-validation/desktop.png),
[1194px table](medical-post-launch-validation/tablet-wide.png),
[1024px landscape cards](medical-post-launch-validation/tablet-landscape.png),
[820px portrait cards](medical-post-launch-validation/tablet-portrait.png),
[390px mobile cards](medical-post-launch-validation/mobile.png).

## Release dependencies and unavailable validation

No live CRM connection or physical iPad/MyInsights environment was available.
This implementation has not been deployed or certified for native offline/sync
behavior. Verify actual object/field availability, record sharing, view/edit
users, save/reload, and synchronization in desktop CRM and the supported iPad
client before release.

Edit controls honor explicit object and field permission denials from Veeva
metadata. Missing edit flags or unavailable metadata alone do not make a
readable checklist read-only; the original supplied source already used this
policy. Every write rechecks the Account/plan context, Medical membership, and
any explicit metadata denials before attempting the native CRM update. CRM
authorizes the save. A rejected update remains an error: status rolls back,
comment drafts are retained, and the affected row is locked after an access
denial. The read-only banner reflects an explicit metadata restriction.

The repository explicitly keeps account-plan pages editable after submission
for approval (`test/submittedApprovalEditable.test.mjs`). This feature preserves
that policy. The Medical product/CRM owner still needs to confirm its
applicability to Account-owned checklist updates. No additional plan-lock rule
or profile allowlist was invented.

Medical operations must provision tasks and real due dates in CRM. Product/CRM
owners must confirm access configuration, plan-lock applicability, supported
device behavior, representative performance expectations, and release sign-off.
The mock date is a reference value only. Package filenames use the existing
packager's UTC timestamps; hashes are in
[package results](medical-post-launch-validation/package-results.json).
