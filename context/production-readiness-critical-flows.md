# Production-readiness critical territorial flows

Source decision: Davies approved these nine issues on 2026-12-05 as critical production-readiness work after comparing the app with `Jubilee_Nation_Management_System_3.pdf`. Work proceeds strictly in order. An item is **Done** only after backend/frontend validation **and** end-to-end Android emulator verification of the affected flow. Do not mark an item done for implementation alone.

UX requirement: every fix must be planned UX-first. Users must not hunt for features, guess labels, or infer hidden workflows. Preserve the current visual quality and design language while making the next action obvious, using the minimum number of steps and clear pastoral terminology.

## Status legend

- **Not started** — documented, no implementation begun
- **In progress** — active implementation or verification
- **Done** — implemented, tested end-to-end in Android emulator, and documented here with evidence
- **Blocked** — requires a user decision, account, deployment, or external service

## Critical issue register

### 1. B4 filing access path — status: Done

**Problem.** The management document requires Zonal, State and Regional pastors to file monthly B4 territorial consolidations. Mobile currently exposes the Summaries tab only to Senior/Resident Pastor, so the pastors meant to file B4 cannot reach the filing surface through normal navigation.

**Required outcome.** Zonal/State/Regional pastors, including acting-seat holders, have an obvious mobile path to monthly territorial summaries and B4 filing without exposing unrelated HQ-only controls. Backend authorization remains the enforcement boundary.

**Verification standard.** Sign in as each relevant territorial role in the Android emulator, locate the B4 path without instruction, open the correct scope, and confirm non-eligible roles do not see or access the route.

### 2. Regional monthly summary generation — status: Done

**Problem.** Monthly summaries are computed for branch, zone, state and HQ, but not `REGION`. Although schema and filing endpoints know about regional summaries, no regional monthly summary rows are created, so Regional pastors cannot file proper regional B4 reports.

**Required outcome.** Monthly aggregation creates accurate regional summaries with totals, branch coverage/reporting rate, and correct scope ownership. Regional pastors can file their regional B4.

**Verification standard.** Backend unit coverage plus emulator verification that a regional-scope pastor sees a generated regional monthly summary and can open its filing flow.

### 3. Upward lower-scope B4 visibility and review chain — status: Done

**Problem.** The document requires the territorial chain to receive and review lower-scope reports upward. Currently non-HQ pastors see only their own scope summaries; State cannot review zonal filings and Regional cannot review state filings beneath them.

**Required outcome.** State pastors can review zonal B4 filings in their state; Regional pastors can review state filings in their region; Resident/Senior can review the national/upstream picture. The mobile UX must make lower-scope filing status and content obvious without cluttering the primary filing task.

**Verification standard.** Emulator verification for at least Zonal→State and State→Regional visibility using scoped accounts, plus forbidden-access checks.

### 4. Complete B4 fields — status: Done

**Problem.** B4 currently stores only `newChurches`, `welfareNote`, and `plansNote`. It does not fully represent the document's consolidated report.

**Required outcome.** Add/document the required pastor-authored fields: challenges and support requested from HQ, transfers/vacancies/personnel movement, structured welfare matters, confidential disciplinary/sensitive matters kept separate, outreach/church-planting narrative, new-member reporting where required, and plans for the next quarter. Numeric attendance/finance/compliance data should remain automatic rather than burdening the pastor.

**Verification standard.** Emulator completion of a B4 form with all fields, correct persistence/reopening, dark/light readability, keyboard-safe entry, and backend validation.

### 5. Territorial escalation acknowledgement and resolution workflow — status: Not started

**Problem.** Pastoral issues, prayer requests and support needs exist only as free text in reports. There is no operational queue for acknowledging, owning, resolving, closing or escalating them upward.

**Required outcome.** Territorial leaders can see issues raised beneath their scope, acknowledge or take ownership, resolve/close items, and escalate unresolved items upward. Permissions enforced in NestJS guards. UX should present only actionable items and make the next step obvious.

**Verification standard.** Emulator flow from branch report issue creation through higher-scope acknowledgement/resolution, including negative permission tests.

### 6. Reporting due, late, escalation and closure lifecycle — status: Not started

**Problem.** Weekly B1 and monthly B4 reminders exist, but accountability is not workflow-driven. There is no strong lifecycle for due, late/missed, escalated, acknowledged and closed.

**Required outcome.** Weekly and monthly reports have accurate due/late state; leaders can see who is late, escalation state, acknowledgement and closure. Notifications align with lifecycle state. Avoid noisy duplicate reminders.

**Verification standard.** Emulator/API verification across boundary dates or testable clock seams; user-facing statuses are clear and role appropriate.

### 7. Quarterly council minutes, decisions and follow-up — status: Not started

**Problem.** The B5 council view is read-only. The document’s Executive Council workflow includes minutes, decisions, resolutions, owners, deadlines and follow-up tracking.

**Required outcome.** Senior/Resident Pastor and authorized council participants can record minutes, decisions/resolutions, owners and deadlines, then track completion/follow-up. The existing council dashboard remains clear and read-only for users without editing rights.

**Verification standard.** Emulator flow for creating and completing a council action, plus read-only behavior for unauthorized roles.

### 8. Annual territorial consolidation — status: Not started

**Problem.** There is no annual territorial consolidation feeding annual review/conference.

**Required outcome.** Provide an annual territorial roll-up/review derived from approved monthly/quarterly data, with clear scope visibility and export/presentation suitable for annual conference review.

**Verification standard.** Emulator verification of annual overview and correct scoping using seeded/test data; backend aggregation tests.

### 9. Acting-seat integration — status: Not started

**Problem.** The primary-plus-acting-seat model exists on pushed branches, but B4 reminders target only primary roles. Acting state/zonal pastors may not be reminded or included consistently. Backend deployment remains a prerequisite for production behavior.

**Required outcome.** Acting-seat holders are treated consistently across filing access, reminders, review visibility, scope ownership and notifications. Document the exact production deployment prerequisite; do not deploy production without Davies's explicit approval.

**Verification standard.** Emulator verification using a dual-seat account, plus unit coverage for seat-aware reminders and access logic.

## Execution log

| Date | Item | Result |
| ---- | ---- | ------ |
| 2026-12-05 | 1 | Started: UX/navigation audit begun. |
| 2026-12-05 | 1 | Done: zonal/state/regional/HQ users now get an explicit Monthly reports path from the dock and Reports screen; administration/member routes remain blocked. Fixed the hidden filing blocker where auto-approved lower-scope aggregates could never receive B4. Backend tests 25/25 pass; API and mobile typechecks pass. Android emulator evidence against a disposable local API: zonal user filed B4 end-to-end in light and dark themes; fixed-footer keyboard verification passed with both File and Cancel fully visible; admin tab/card/direct-route access remained blocked. Evidence contact sheets: `/home/ubuntu/jnic-test-artifacts/b4local-contact.jpg`, `/home/ubuntu/jnic-test-artifacts/b4dark-proof-contact.jpg`, `/home/ubuntu/jnic-test-artifacts/b4fix-contact.jpg`. |

| 2026-12-05 | 2 | Done: monthly aggregation now creates `REGION` summaries with correct totals, coverage and reporting rate. Backend regression coverage added; suite 26/26 passes and API typecheck passes. Android emulator evidence against disposable local API: `regional@jnic.org` saw only `National Region`, correct totals (`75 attendance · ₦160,000`), `B4 due`, filed regional B4 end-to-end in light/dark with keyboard-safe fixed footer, and the row changed to `B4 filed by National Regional Pastor`. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/b4regional-contact.jpg`. |
| 2026-12-05 | 3 | Done: monthly-summary visibility now implements the direct upward chain: State sees incoming zonal filings, Regional sees incoming state filings, HQ/Resident/Senior sees incoming regional filings plus states not yet assigned to regions, while owned dual-seat scopes remain in `Your territory` and are not duplicated. Backend returns explicit `scopeRelation`; state/region branch coverage now counts zone-less branches. Backend tests 29/29 pass; API/mobile typechecks pass. Android emulator verification passed for zonal, state, regional and HQ users against disposable local API: sections `Your territory`/`Incoming filings` were clear, incoming rows exposed read-only detail sheets, filed content was readable, unfilled incoming rows exposed no File B4 action, zonal users saw no incoming section, dark/light contrast passed, and the confusing premature HQ `PENDING LP APPROVAL` label was corrected to `B4 due`. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/chain2-contact.jpg`. |
| 2026-12-05 | 4 | Done: B4 filing now covers the management document fields while attendance, finance and converts remain automatic. Added persisted fields for new members, outreach/church-planting narrative, pastor transfers, pastoral vacancies, personnel movement, open/resolved welfare cases, welfare notes, challenges, HQ support requests, confidential/sensitive matters, and next-quarter plans. Backend validation/serialization and partial-update preservation are covered; tests 31/31 pass and API/mobile typechecks pass. Android emulator verification against disposable local API: state pastor completed the full form end-to-end with exact values in dark theme, fixed footer remained usable with keyboard open in light/dark, all values persisted after app reset, detail review grouped the fields clearly with confidential matters separate and plans labeled next quarter, and regional reviewer could read the incoming filing without a File action. Minor plural grammar found during review was corrected (`1 transfer · 2 vacancies`). Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c4-contact.jpg`. |
