# Due-date comparison with the working Account Plan

Compared the supplied `Account_plan_SOURCE_Code.zip` with the current Medical
Post Launch source. The reference contains Critical Activities with working
due-date rendering; it does not contain a Post-Launch Checklist implementation.

| Area | Reference Account Plan | Medical Post Launch |
| --- | --- | --- |
| CRM date field | `KPH_To_Be_Completed_By__c` on Critical Activities | `KPH_Due_Date__c` on `KPH_Post_Launch_Checklist_Item__c` |
| Read path | Veeva `runQuery`, then unwrap the returned field | Veeva `runQuery`, retaining the date cell until normalization |
| Display | Pass the unwrapped date to `formatDateLabel` | Normalize the date, then call `formatDateLabel` |

The bundled `public/static/MyInsightsLibrary.js` is identical after normalizing
line endings. Both projects also share the same generic cell-unwrapping and
`parseDate`/`formatDateLabel` logic. The CRM field mappings above serve different
objects and must not be interchanged.

The relevant difference is Medical's additional date validation. The reference
formatter accepts month-first dates such as `04/04/2027` and `4/4/2027` through
JavaScript's date parser. Medical's earlier normalization accepted year-first
strings and rejected these values, producing “Not provided.”

This can occur through the bundled Veeva library itself. Its `getCRMDate` parser
recognizes year-first formats; when it cannot parse a month-first value, it
preserves that string in both `value` and `display` on the date cell. The
reference formatter can still display it, while Medical needs explicit
`MM/DD/YYYY` support when reading that cell.

The Medical update adds calendar-validated `MM/DD/YYYY` support, including
nested date cells, while retaining its existing date-only and ISO handling.
The checklist displays these dates as `MM-DD-YYYY`, matching the requested
front-end style; its stored and normalized dates retain their original format.
Copying the reference's unrestricted `new Date` fallback would lose validation
and can shift an ISO midnight to the preceding day in Jamaica. Invalid dates
must remain invalid, and dates must retain the CRM calendar day.

Validation covers the bundled Veeva response, normalization, and rendered date
cell. This source comparison and local validation do not verify a deployed CRM
report, field access, or device synchronization; those still require a live
CRM retest.
