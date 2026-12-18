# Product Requirements Document: Medical Post Launch Checklist

| Document property | Value |
| --- | --- |
| Product | Kite Account Planning — MyInsights |
| Feature | Medical Post Launch Checklist |
| Version | 2.0 — Medical-only production requirements |
| Date | November 17, 2026 |
| Product owner | To be assigned |
| Target release | To be confirmed |
| Basis | User-confirmed Medical-only scope, supplied Medical screenshot, and existing repository integration |

## 1. Product definition and scope decision

The Medical Post Launch Checklist provides MSLs and authorized Medical team members with an account-level record of post-launch education and follow-up activities. Users open the checklist directly, review the accountable role and due date, mark tasks complete, and record short execution comments.

**Medical is the production experience.** It is not a preview option or a function selected by the user. The page loads Medical checklist records automatically in both production and local development.

**Remove the function toggle entirely.** Do not render the “Checklist Function” label, Medical / Commercial tabs, function counts, or a substitute selector in any runtime. The screenshot supplied in the conversation is the visual reference for the Medical checklist table; omit its entire top function-switching row and the space reserved for that row.

Version 2.0 supersedes the mixed-function scope in versions 1.0 and 1.1. Commercial / Market Access tasks, KPI dashboards, reach calculations, milestone cards, and Guidance & Resources panels are excluded from this Medical feature. They are not dependencies of this release.

This document specifies the production target. It does not certify that the current application already implements the target or has passed live CRM/device validation. Section 13 lists the implementation changes required from the existing baseline.

## 2. Objectives and users

The feature must centralize Medical post-launch work, make accountability and due dates clear, and support quick, reliable updates in desktop and iPad MyInsights.

| User | Responsibility |
| --- | --- |
| MSL | Review assigned Medical tasks, update completion status, and capture brief execution comments. |
| Authorized Medical team lead / reviewer | Review account-level Medical execution progress within the approved CRM access model. |
| CRM / business operations administrator | Provision Medical task records, accountable roles, due dates, and access outside this page. |

“MSL” in the Accountable column describes task accountability. It must not be treated as an application permission check. CRM permissions and the approved access configuration determine who may view or update records.

## 3. Release scope

### Included

- Direct access to the Medical checklist within the selected account plan.
- Account-scoped records filtered to `KPH_Checklist_Function__c = 'Medical'`.
- Five columns: Checklist Item, Accountable, Due Date, Status, and Comments.
- Two editable statuses: Not Started and Completed.
- Inline comments with a 255-character limit and save on blur.
- CRM persistence, save feedback, failure recovery, and session cache updates.
- Sorting through desktop column headers.
- Responsive task cards for narrower desktop/tablet and mobile widths.
- Loading, empty, access-denied, read-only, and save-error behavior.

### Excluded

- Any function toggle, function tab, function badge count, or function-switching label.
- Commercial / Market Access checklist records or navigation to that checklist from this page.
- KPI cards, reach metrics, Trifecta, activation dates, first-apheresis milestones, progress bars, and dashboard icons.
- Guidance & Resources, quick links, and Work in Progress links.
- Creating or deleting tasks, or editing task descriptions, accountable roles, function assignments, or due dates in this page.
- Automatic task generation, launch-relative scheduling, reminders, escalations, bulk editing, attachments, a dedicated export, and a new approval workflow.
- Patient-level records or patient data entry.

## 4. User journey

1. Open an account plan and select **Medical Post Launch Checklist** in the sidebar.
2. The page resolves the account and loads its Medical checklist directly.
3. Review task descriptions, accountable roles, and due dates.
4. Change a task to Completed when finished, or back to Not Started when reopening it.
5. Enter or revise a comment; move focus away from the field to save.
6. Review saving feedback or an actionable error and retry if needed.
7. Return later or reload the page to see persisted CRM values.

No function selection, dashboard review, or resource-link step is part of this journey. Retain the surrounding account-plan shell and account context.

## 5. Medical checklist content

The five Medical activities shown in the supplied screenshot form the release task template:

| Checklist item | Accountable |
| --- | --- |
| Additional education provided post-activation | MSL |
| Assess site confidence in clinical and AE management after activation | MSL |
| Confirm site review of PI and address additional questions | MSL |
| Determine expected timeframe for first Anito-cel administration in the first 30, 60, 90 days after approval | MSL |
| Offer First Patient Experience | MSL |

Provision these activities in CRM for eligible accounts. Render the actual CRM records rather than hard-coding five rows in the UI. Additional valid Medical records for the account must also render; the UI must not silently cap the result at five.

The screenshot shows `04/04/2027` for each due date and Not Started for each status. Use those values to reproduce the reference with mock data. Production due dates and saved statuses must come from the corresponding CRM records. The screenshot date is not a global production deadline or a date to assign automatically.

The expected-timeframe task is descriptive checklist content. It does not introduce an automatic 30/60/90-day calculation or a patient entry form.

## 6. Functional requirements

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| MED-01 | Open directly as Medical. | Production and local development open the same Medical-only experience without a selection step. |
| MED-02 | Remove the entire function-switching UI. | No function label, toggle, tabs, function counts, or hidden keyboard-focusable switching controls exist in the page. No empty switcher container remains. |
| MED-03 | Query only the current account's Medical records. | Query by the resolved Account identifier and exact Medical function value. Do not fetch both functions and rely solely on visual filtering. Defensively exclude any returned non-Medical or other-account records. |
| MED-04 | Preserve Account ownership. | Checklist records belong to the Account, not the Account Plan. Two plans for one account show the same Medical records, subject to CRM permissions. Switching accounts must not show the previous account's rows or drafts. |
| MED-05 | Display five fields. | Show task description, accountable role, due date, status, and comments. Missing accountable or due-date values display “Not provided.” Exclude records without an identifier or usable task description. |
| MED-06 | Sort consistently. | Initially sort by due date ascending, then task description alphabetically; missing due dates appear last. Each desktop column header toggles ascending/descending sorting. Dates sort chronologically. |
| MED-07 | Display dates consistently. | Show valid due dates as MM/DD/YYYY, matching the reference. Do not shift a date-only CRM value to a different day through timezone conversion. |
| MED-08 | Support exactly two statuses. | The select offers Not Started and Completed. The save service rejects other values. Blank or unsupported loaded statuses display as Not Started without automatically writing a correction to CRM. |
| MED-09 | Save status immediately. | Changing status starts a CRM update and temporarily disables that row's status control. An optimistic display is allowed, but failure restores the previous status and shows an actionable error. |
| MED-10 | Edit comments inline. | Use a vertically resizable text area with “Add comments” placeholder and a 255-character limit. Save changed text on blur. Unchanged text triggers no write; clearing a comment saves an empty value. Enforce the limit in the UI and save service. |
| MED-11 | Explain comment save state. | Disable the field while its write is pending and show “Saving…”. On failure, retain the draft and show a row-associated error. Refocusing and leaving a changed field must allow retry. |
| MED-12 | Preserve concurrent updates. | Serialize writes to the same checklist record while allowing independent rows to save. Status and comment changes made in quick succession must both survive in CRM, the visible row, and the page cache. An older response must not overwrite a newer field value. |
| MED-13 | Keep cache and navigation consistent. | Successful changes appear when returning to the page during the session and after reloading from CRM. Pending responses from a previous account must not update the new account's view. Preserve or explicitly handle an unsaved/failed draft before navigation discards it. |
| MED-14 | Distinguish loading, empty, and failure. | Show loading while retrieving records. A successful empty response displays “No Medical post-launch checklist items are available for this Account.” Missing context, access failures, and query failures show actionable errors rather than an empty checklist. |
| MED-15 | Support authorized read-only use. | Users with view access and no edit access can read tasks, but cannot change status or comments. Enforce the agreed account-plan lock rule and CRM permissions. No unauthorized update may be reported as saved. |
| MED-16 | Keep the page limited to the checklist. | Render no KPI or resource panels and issue no stakeholder/call queries solely for a removed dashboard. Checklist loading must have no reach or milestone dependency. |
| MED-17 | Support desktop and iPad editing. | Apply the layout, touch, and accessibility requirements in section 8. Long text and edit controls remain readable and usable. |

At widths of 1100px or less, retain the existing labeled-card layout and default sort order. The desktop header and sort buttons are hidden in that layout; a separate compact sorting control is outside this release scope.

## 7. Data and CRM integration

Source object: `KPH_Post_Launch_Checklist_Item__c`.

| Product field | CRM field | Editable here |
| --- | --- | --- |
| Record identifier | `Id` | No |
| Function discriminator | `KPH_Checklist_Function__c` | No; fixed to Medical for this feature |
| Checklist item | `KPH_Checklist_Item__c` | No |
| Accountable | `KPH_Accountable__c` | No |
| Due date | `KPH_Due_Date__c` | No |
| Status | `KPH_Status__c` | Yes |
| Comments | `KPH_Comments__c` | Yes; maximum 255 characters |
| Account association | `KPH_Account__c` | No |

Resolve the Account from the selected plan's account association, using the shell account context as the existing fallback. A missing Account identifier must stop the query and display an error. Handle equivalent 15- and 18-character Salesforce identifiers using the repository's supported matching helpers.

The query must require the resolved Account and `KPH_Checklist_Function__c = 'Medical'`. Retain the function field as an internal discriminator even though no selector appears in the UI.

Writes must target the existing Medical checklist record and include only changed editable fields: `KPH_Status__c` and/or `KPH_Comments__c`. Reject a missing record identifier, unsupported status, over-limit comments, or a request with no editable fields. Do not create records or change account/function associations through this feature.

Use the existing Veeva data-service wrappers and their supported online/offline behavior. Verify CRM object access, field access, record visibility, and device availability for the target Medical users. UI filtering does not replace CRM access controls.

This feature does not require stakeholder-map queries, call queries, reach launch dates, KPI data sources, or guidance URLs.

## 8. Visual and responsive requirements

### Screenshot reference and page structure

Use the Medical screenshot supplied with this request as the desktop visual reference for the table. Remove the top “Checklist Function” label and the Medical / Commercial toggle with its 5/9 counts. Start the checklist beneath the normal account-plan page heading/context without preserving the removed row's gap.

Use **Medical Post Launch Checklist** as the feature's visible sidebar/page label and accessible page name. Existing internal identifiers such as `PostCallExecution` and `post-call-execution` may remain for compatibility.

| Element | Production presentation |
| --- | --- |
| Page | Full available width within the account-plan shell, with a pale background and no page-level horizontal overflow. |
| Desktop table | Rounded white container, thin light-blue border, pale blue gradient header, subtle cell dividers, and alternating white / very pale blue rows (`#f5f8ff`). |
| Header | Five labels in the reference order, bold teal-blue text, and sort indicators. |
| Checklist Item | Bold dark text that wraps naturally for long activity descriptions. |
| Accountable | MSL for the reference tasks; display the actual CRM value. |
| Due Date | Compact, readable MM/DD/YYYY value. |
| Status | Native select styled as a rounded pill with a dropdown indicator. Not Started uses neutral gray; Completed uses pale blue and blue text. |
| Comments | Wide, white, bordered text area with modest 4px rounding, “Add comments” placeholder, vertical resizing, and visible focus treatment. |
| Column priority | Give Comments the largest share of width, followed by Checklist Item. Keep Due Date compact without clipping dates. |

The existing checklist CSS provides a starting point for dimensions: desktop column minimums of 200 / 150 / 105 / 168 / 367px in displayed order, approximately 12px container rounding, and a 50px minimum desktop comment height. Use the supplied screenshot to assess the rendered result within the actual shell.

### Responsive layout

| Viewport / input | Required behavior |
| --- | --- |
| Above 1280px | Five-column table; contain any necessary horizontal scroll inside the table rather than the page. |
| 1101–1280px | Compact five-column table; wrap descriptions and accountable text and preserve usable Status and Comments. |
| 1100px or less | Labeled task cards, with desktop column headers hidden. Description, Status, and Comments span the card width. |
| 601–1100px, landscape | Accountable and Due Date may share a two-column row within each task card. |
| 1100px or less, portrait | Each of the five fields has its own full-width labeled row. |
| 600px or less | One field per labeled row regardless of orientation. |
| Coarse touch input | Normally use 44px-high status controls with 16px text; comment fields have at least 64px height and 16px text. |

The existing CSS has a later width-specific rule at 1101–1366px that makes the status select 32px high with 11px text, overriding the general touch rule where both match. This compact table treatment may be retained if device validation confirms it remains readable and usable.

Task cards use white backgrounds, blue left accents, pale blue field labels, and clear field separation. Accountable text must not cover dates or edit controls. Avoid requiring a nested horizontal pan to edit a task card.

### Accessibility

- Support keyboard navigation, visible focus, and accessible names for status and comments that identify the task.
- Announce errors and save feedback and expose sort direction for desktop column headers.
- Identify status through text as well as color.
- Remove the function switch from both the visible UI and accessibility tree.
- Preserve the readable checklist in read-only mode and make editing restrictions clear.

## 9. Reliability and production quality

- Keep status rollback limited to the failed change; do not discard a successfully saved comment on the same row.
- Preserve comment drafts after failures and avoid silently presenting an unsaved draft as persisted.
- Validate rapid comment-blur/status-change interactions and account switches during pending requests.
- Reflect successful writes in the page cache without applying stale row snapshots over newer changes.
- Follow the existing CRM permission and error-handling mechanisms; do not invent new profile names or access rules.
- Verify actual saves, refresh behavior, and supported offline/sync behavior in desktop CRM and iPad environments. Mock success does not establish native device compatibility.
- Use representative Medical records to assess load/save responsiveness. Numeric performance targets remain to be agreed before release sign-off.

## 10. Release acceptance scenarios

1. **Direct Medical entry:** Production and mock builds open Medical records immediately. No function label, toggle, tab counts, or alternate function control appears or receives keyboard focus.
2. **Medical query scope:** Inspect the request and confirm Account plus exact Medical function filtering. Mixed-function response data must not expose non-Medical tasks.
3. **Account isolation:** Switch between accounts and between plans for the same account; confirm correct account-level records and no leaked drafts or stale responses.
4. **Reference content:** With the five reference records, verify the exact Medical descriptions, MSL accountability, and screenshot-style layout. Additional valid Medical records also render.
5. **CRM dates:** Confirm MM/DD/YYYY formatting without timezone day shifts. Reference mock dates show 04/04/2027; production uses each record's actual date.
6. **Status persistence:** Complete and reopen a task, navigate away, and reload; verify the persisted status and that only two options are offered.
7. **Comments:** Save empty, multiline, and 255-character comments; verify unchanged values cause no write and an over-limit service payload is rejected.
8. **Failure recovery:** Force status and comment failures. Confirm appropriate rollback, retained comment drafts, actionable feedback, and a successful retry.
9. **Concurrent edits:** Save comments and status rapidly on the same row and on different rows; confirm CRM, local UI, and cache preserve both updates.
10. **Sort and missing values:** Test each desktop header in both directions, chronological dates, missing dates last, and “Not provided” fallbacks. Card layouts retain the current order.
11. **Loading and errors:** Distinguish loading, a successful empty response, missing account context, denied access, and a failed query.
12. **Permissions:** Verify editable and read-only users and the agreed plan-lock rule against actual CRM access; rejected writes cannot appear successful.
13. **Checklist-only experience:** Confirm no dashboard, KPI, guidance panel, placeholder resource links, or dashboard-specific stakeholder/call requests remain on this page.
14. **Responsive interaction:** Check representative 1440px desktop, 1194px landscape, 1024px landscape, 820px portrait, and 390px mobile widths. Confirm task wrapping, card transitions, visible edit controls, and contained scrolling.
15. **Native runtime:** Verify the actual MyInsights desktop and supported iPad flows, including save/reload and supported synchronization behavior.

## 11. Remaining release dependencies

Medical production scope and removal of the toggle are confirmed requirements, not open decisions. The following operational items still require resolution or explicit release-owner acceptance:

| Dependency | Suggested owner | Required outcome |
| --- | --- | --- |
| Medical record access | Medical product owner / CRM owner | Confirm who can view and edit Medical records and configure CRM access accordingly. |
| Account-plan lock applicability | Product owner / CRM owner | Define whether Medical updates follow the plan approval lock and verify implementation. |
| Task provisioning | Medical operations | Provision the five-task template for eligible accounts and confirm accountable roles and actual due dates. |
| CRM / iPad availability | CRM platform owner | Verify object/field availability, writes, errors, and supported offline/sync behavior. |
| Performance expectations | Product owner / engineering | Agree representative data sizes and acceptable load/save response targets. |
| Release validation | Product owner / QA | Complete section 10 scenarios and document any accepted limitations. |

No Commercial KPI formula, reach start date, milestone data-source decision, or resource URL is required for this Medical release.

## 12. Success measures

| Measure | Definition |
| --- | --- |
| Adoption | Percentage of eligible accounts with at least one Medical checklist update during the agreed reporting period. |
| Medical completion | Completed Medical checklist records divided by all Medical checklist records in the agreed account scope. |
| Update reliability | Successful status/comment saves divided by attempted saves. |

Targets, reporting periods, and instrumentation remain to be defined. These are reporting measures, not requests for new on-page KPI cards. On-time completion reporting would require a reliable completion timestamp/history and is outside the current UI scope.

## 13. Implementation changes and AI rebuild handoff

### Required changes from the current mixed-function implementation

1. Set the page to Medical directly and change its checklist query to Account plus Medical only.
2. Remove function-switching props, state, markup, labels, counts, and page-specific toggle styles. Do not retain a preview-only selector.
3. Remove the dashboard and resource markup from this feature and disconnect its reach-fetch effect and demonstration milestone values. Remove obsolete page-specific imports/props; preserve shared utilities used elsewhere.
4. Update navigation/page/accessibility labels to Medical Post Launch Checklist while preserving compatible internal route identifiers.
5. Retain the Medical table, status/comment persistence, responsive task cards, and Account ownership rules.
6. Address persistence, cache concurrency, permission, and error-state requirements in this PRD rather than assuming the existing baseline already satisfies them.
7. Use the five Medical rows for mock reference data and apply the same Medical-only query/UI behavior in mock and live builds.
8. Update tests that currently expect the toggle, Commercial dashboard, resource links, or dashboard queries so they validate the new Medical-only behavior. Do not retain obsolete UI requirements just to satisfy old tests.

### Inputs and boundaries

Supply this PRD, the repository, and the Medical screenshot from the conversation to the implementing AI. The screenshot governs the table's desktop appearance; this PRD explicitly removes its function-switching row and defines smaller-screen behavior.

Retain the React/Vite application, account-plan shell, Veeva wrappers, shared sort/date helpers, and supported mock/live data-service separation. Use real CRM records in production and a clearly labeled mock adapter locally. Do not invent CRM fields, permission groups, production dates, or completion-history capabilities. Preserve unrelated working-tree changes.

### Validation and delivery

Existing relevant regression files include `test/postCallExecutionTab.test.mjs` and `test/postCallExecutionReachKpi.test.mjs`. The latter currently contains both checklist data-service and reach checks. Preserve relevant checklist coverage, update it for Medical filtering, and separate or retire feature-specific reach tests as appropriate without removing shared coverage required elsewhere.

After updating the applicable tests, run the focused suite, rendered desktop/tablet checks, and the production build (`npm run build`). Follow repository packaging checks when delivering a MyInsights ZIP. Source assertions and mocks do not replace native CRM/device verification.

The implementation handoff must identify changed files, tests/build results, unresolved operational decisions, and unavailable validation environments. Do not claim the feature is deployed or device-verified based solely on this PRD.

### Suggested build prompt

> Build the production Medical Post Launch Checklist from this PRD and the supplied Medical screenshot. Load only the current Account's Medical checklist records. Remove the entire function-switching row in all runtimes. Render the five-column Medical table with status and inline comments, and the specified responsive task cards. Implement reliable CRM persistence, permissions, cache updates, and failure recovery. Match the screenshot's table styling while omitting its toggle. Validate against all acceptance scenarios, update obsolete mixed-function tests, run the production build, and report unresolved deployment dependencies and unavailable native validation.

## 14. Repository references

These files contain the existing baseline and must be adapted to the Medical production requirements above:

- [Checklist component](../src/pages/PostCallExecution/index.jsx)
- [Checklist query and save service](../src/lib/dataservice/accountPlan/postCallExecution.js)
- [Navigation and page-cache integration](../src/App.jsx)
- [Existing Medical reference records](../src/lib/mockData/fixtures.js)
- [Checklist styles](../src/pages/PostCallExecution/PostCallExecution.css)
- [UI regression checks to update](../test/postCallExecutionTab.test.mjs)
- [Data-service regression checks to adapt](../test/postCallExecutionReachKpi.test.mjs)

The Medical-only requirements in this version supersede conflicting mixed-function behavior in these files. This revision changes the specification only; application implementation and production validation are separate work.
