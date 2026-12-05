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

### 5. Territorial escalation acknowledgement and resolution workflow — status: Done

**Problem.** Pastoral issues, prayer requests and support needs exist only as free text in reports. There is no operational queue for acknowledging, owning, resolving, closing or escalating them upward.

**Required outcome.** Territorial leaders can see issues raised beneath their scope, acknowledge or take ownership, resolve/close items, and escalate unresolved items upward. Permissions enforced in NestJS guards. UX should present only actionable items and make the next step obvious.

**Verification standard.** Emulator flow from branch report issue creation through higher-scope acknowledgement/resolution, including negative permission tests.

**Implemented design.** Use `TerritorialEscalation` rows generated from non-empty weekly `pastoralIssues` and `prayerRequests` fields; `prayerRequests` represents the document's prayer/support requests. One row per report field avoids destructive free-text parsing. Initial ownership routes to the nearest manned district/zone/state/region/HQ scope, skipping unmanned levels consistently with weekly forwarding. Only the current scope seat or HQ can acknowledge, resolve, close, or escalate upward. Branch owners can view outcomes; prior actors retain visibility. Resolution requires a note. Escalation moves ownership upward and notifies the receiving scope. Mobile UX should expose a clear territorial care/action queue from the Reports area, not bury actions inside report details.

### 6. Reporting due, late, escalation and closure lifecycle — status: Done

**Problem.** Weekly B1 and monthly B4 reminders exist, but accountability is not workflow-driven. There is no strong lifecycle for due, late/missed, escalated, acknowledged and closed.

**Required outcome.** Weekly and monthly reports have accurate due/late state; leaders can see who is late, escalation state, acknowledgement and closure. Notifications align with lifecycle state. Avoid noisy duplicate reminders.

**Verification standard.** Emulator/API verification across boundary dates or testable clock seams; user-facing statuses are clear and role appropriate.

**Implemented design.** `ReportingFollowup` rows are generated for weekly B1 branch filings and monthly B4 zone/state/region filings once the due window opens. Weekly B1 is due Monday at 12:00 Africa/Lagos and late after that Monday closes; monthly B4 is due on the 7th after month-end and late after that day closes. Initial ownership routes to the next manned territorial supervisor; owners can acknowledge, escalate upward with a note, or manually close only with an explanation. Filing the required report closes the item automatically. HQ retains final authority; responsible pastors and prior actors can follow read-only. Hourly lifecycle sync creates due rows, marks late rows and closes filed rows; reminders now use the correct Sunday week key and previous-month B4 period. Mobile exposes a clear `Reporting follow-up` entry, Open/Closed/All filters, lifecycle detail and keyboard-safe action sheets. Monthly reports default to the latest completed month, hide premature filing, and label incomplete months distinctly.

### 7. Quarterly council minutes, decisions and follow-up — status: Done

**Problem.** The B5 council view is read-only. The document’s Executive Council workflow includes minutes, decisions, resolutions, owners, deadlines and follow-up tracking.

**Required outcome.** Senior/Resident Pastor and authorized council participants can record minutes, decisions/resolutions, owners and deadlines, then track completion/follow-up. The existing council dashboard remains clear and read-only for users without editing rights.

**Verification standard.** Emulator flow for creating and completing a council action, plus read-only behavior for unauthorized roles.

**Implemented design.** `CouncilMeeting` stores one minutes record per quarter/year. `CouncilAction` stores decisions, resolutions and follow-up assignments with owner, deadline, status and completion note/actor. Senior/Resident Pastor and the Administration Directorate director/secretary can record/manage council business; Regional Pastors and Directorate directors can view council material, and assigned owners can move their own actions in progress or complete them with a required note. Unauthorized roles are backend-forbidden and mobile-hidden. Mobile exposes the B5 dashboard plus a clear `Minutes and follow-up` section, keyboard-safe minutes/action sheets, owner chips and quick deadline choices. Reports includes a clear `Quarterly council` entry only for council participants.

### 8. Annual territorial consolidation — status: Done

**Problem.** There is no annual territorial consolidation feeding annual review/conference.

**Required outcome.** Provide an annual territorial roll-up/review derived from approved monthly/quarterly data, with clear scope visibility and export/presentation suitable for annual conference review.

**Verification standard.** Emulator verification of annual overview and correct scoping using seeded/test data; backend aggregation tests.

**Implemented design.** `/summaries/annual` derives annual territorial consolidation only from approved monthly summaries. Zonal, State, Regional and HQ users receive their own highest territorial scope; lower/branch-only authority is forbidden. The response aggregates annual totals, quarterly totals, monthly detail and B4 filing compliance for completed months only. Mobile exposes an `Annual consolidation` entry from Reports, year navigation, scope-aware presentation, filing-compliance explanation, and conference-ready plain-text sharing that intentionally excludes confidential notes.

### 9. Acting-seat integration — status: Done

**Problem.** The primary-plus-acting-seat model exists on pushed branches, but B4 reminders target only primary roles. Acting state/zonal pastors may not be reminded or included consistently. Backend deployment remains a prerequisite for production behavior.

**Required outcome.** Acting-seat holders are treated consistently across filing access, reminders, review visibility, scope ownership and notifications. Document the exact production deployment prerequisite; do not deploy production without Davies's explicit approval.

**Verification standard.** Emulator verification using a dual-seat account, plus unit coverage for seat-aware reminders and access logic.

**Implemented design.** B4 reminders now use the seat-capable role chain rather than primary roles only. A dual-seat pastor receives one clear notification listing every independent B4 due, while zonal/state ancestry is not mistaken for an acting higher seat. Assignment integration tests cover acting-seat filing and dual-seat review visibility. Migration `20261205230000_clear_inherited_acting_seats` is the production data-safety step: because acting seats did not exist before this release, it clears inherited lower scope ids that could otherwise be misinterpreted as intentional acting seats, while preserving primary/ancestor ids. After the backend branch is deployed to Render, administrators must explicitly assign any real acting seats; until then production does not have the new behavior.

## Execution log

| Date | Item | Result |
| ---- | ---- | ------ |
| 2026-12-05 | 1 | Started: UX/navigation audit begun. |
| 2026-12-05 | 1 | Done: zonal/state/regional/HQ users now get an explicit Monthly reports path from the dock and Reports screen; administration/member routes remain blocked. Fixed the hidden filing blocker where auto-approved lower-scope aggregates could never receive B4. Backend tests 25/25 pass; API and mobile typechecks pass. Android emulator evidence against a disposable local API: zonal user filed B4 end-to-end in light and dark themes; fixed-footer keyboard verification passed with both File and Cancel fully visible; admin tab/card/direct-route access remained blocked. Evidence contact sheets: `/home/ubuntu/jnic-test-artifacts/b4local-contact.jpg`, `/home/ubuntu/jnic-test-artifacts/b4dark-proof-contact.jpg`, `/home/ubuntu/jnic-test-artifacts/b4fix-contact.jpg`. |

| 2026-12-05 | 2 | Done: monthly aggregation now creates `REGION` summaries with correct totals, coverage and reporting rate. Backend regression coverage added; suite 26/26 passes and API typecheck passes. Android emulator evidence against disposable local API: `regional@jnic.org` saw only `National Region`, correct totals (`75 attendance · ₦160,000`), `B4 due`, filed regional B4 end-to-end in light/dark with keyboard-safe fixed footer, and the row changed to `B4 filed by National Regional Pastor`. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/b4regional-contact.jpg`. |
| 2026-12-05 | 3 | Done: monthly-summary visibility now implements the direct upward chain: State sees incoming zonal filings, Regional sees incoming state filings, HQ/Resident/Senior sees incoming regional filings plus states not yet assigned to regions, while owned dual-seat scopes remain in `Your territory` and are not duplicated. Backend returns explicit `scopeRelation`; state/region branch coverage now counts zone-less branches. Backend tests 29/29 pass; API/mobile typechecks pass. Android emulator verification passed for zonal, state, regional and HQ users against disposable local API: sections `Your territory`/`Incoming filings` were clear, incoming rows exposed read-only detail sheets, filed content was readable, unfilled incoming rows exposed no File B4 action, zonal users saw no incoming section, dark/light contrast passed, and the confusing premature HQ `PENDING LP APPROVAL` label was corrected to `B4 due`. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/chain2-contact.jpg`. |
| 2026-12-05 | 4 | Done: B4 filing now covers the management document fields while attendance, finance and converts remain automatic. Added persisted fields for new members, outreach/church-planting narrative, pastor transfers, pastoral vacancies, personnel movement, open/resolved welfare cases, welfare notes, challenges, HQ support requests, confidential/sensitive matters, and next-quarter plans. Backend validation/serialization and partial-update preservation are covered; tests 31/31 pass and API/mobile typechecks pass. Android emulator verification against disposable local API: state pastor completed the full form end-to-end with exact values in dark theme, fixed footer remained usable with keyboard open in light/dark, all values persisted after app reset, detail review grouped the fields clearly with confidential matters separate and plans labeled next quarter, and regional reviewer could read the incoming filing without a File action. Minor plural grammar found during review was corrected (`1 transfer · 2 vacancies`). Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c4-contact.jpg`. |
| 2026-12-05 | 5 | Done: weekly `pastoralIssues` and `prayerRequests` now generate territorial care-queue items automatically, route to the nearest manned territorial level, and support acknowledge, resolve-with-required-note, close, and upward escalation with receiving-scope notification. Branch owners can follow outcomes read-only; prior actors keep follow-up visibility; unauthorized regional/admin access remains blocked; HQ can intervene as final authority. Backend tests 35/35 pass; API/mobile typechecks pass. Android emulator verification passed end-to-end: state acknowledged and resolved the escalated pastoral issue with keyboard-safe note entry in light theme; zonal acknowledged and closed the prayer/support item in dark theme; branch owner reviewed both outcomes read-only; regional/admin negative checks passed; a fresh weekly report for 2026-12-13 generated a new zonal care item automatically, and after zonal escalation the zonal view correctly became read-only follow-up. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c5-contact.jpg`. |
| 2026-12-05 | 6 | Done: weekly B1 and monthly B4 accountability now have persisted due/late/acknowledged/escalated/closed follow-up lifecycles. Weekly deadlines use Monday 12:00 Lagos with late state after the day closes; monthly deadlines use the 7th after month-end. Owners can acknowledge, escalate upward with a note, or manually close only with an explanation; filing closes the item automatically. Reminders now use the correct Sunday week key and previous-month B4 period, hourly lifecycle sync keeps states current, and initial/escalation notifications are single-event rather than repeated noise. Backend boundary/action tests brought the suite to 42/42; API/mobile typechecks pass. Android emulator verification passed end-to-end against disposable local API: zonal users found the queue without hunting and saw read-only ownership/closure explanations; state acknowledged the escalated weekly item; state escalated the late zonal B4 to the regional level with keyboard-safe note entry in dark theme; light/dark footers remained usable; admin direct access stayed blocked. Follow-up regression confirmed manual closures explicitly say `Closed manually`, Monthly reports default to the latest completed month, and premature filing is hidden for incomplete months. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c6-contact.jpg`; regression captures `/home/ubuntu/jnic-test-artifacts/c6reg-manual-closed-prefix.png`, `/home/ubuntu/jnic-test-artifacts/c6reg-monthly-default-complete.png`, `/home/ubuntu/jnic-test-artifacts/c6reg-monthly-in-progress.png`. |
| 2026-12-05 | 7 | Done: quarterly council now supports minutes plus decisions/resolutions/follow-up actions with owners, deadlines, in-progress state and completion notes. Senior/Resident or Administration secretariat can record/manage; Regional Pastors and Directorate directors can view; assigned owners can progress/complete their own actions; unauthorized zonal access is blocked. B5 council visibility now includes legitimate council participants instead of HQ-only. Backend tests 46/46 pass; API/mobile typechecks pass. Android emulator verification passed end-to-end against disposable local API: lead found the council entry from Reports, edited minutes with keyboard-safe light-theme sheet, created a resolution for National Regional Pastor with owner/deadline controls; regional saw no management controls, marked it in progress, completed it with a keyboard-safe dark-theme note; completed detail showed the exact note/actor and no further actions; zonal had no entry and direct access was blocked. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c7-contact.jpg`. |
| 2026-12-05 | 8 | Done: annual territorial consolidation now derives from approved monthly summaries only, scoped to the viewer's highest zonal/state/regional/HQ territory. It presents annual totals, quarterly totals, monthly detail, filing compliance and a conference-ready plain-text share export while excluding confidential notes. Backend aggregation/permission tests brought the suite to 48/48; API/mobile typechecks pass. Android emulator verification passed end-to-end against disposable local API: zonal users found the entry and saw correct Victoria Island totals/compliance; state and regional users saw correct scope labels; HQ saw approved national totals rather than zero; year navigation and dark theme passed; Android share sheet opened with the expected export; branch users had no entry and direct access was blocked. Minor plural grammar found in review was corrected. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c8-contact.jpg`. |
| 2026-12-05 | 9 | Done: acting seats are now integrated across B4 reminders, filing ownership, review visibility, scope ownership and notifications. Reminders use seat-capable roles, group multiple due B4s into one clear notification, and no longer treat a zonal pastor's ancestor `stateId` as an acting state seat. Backend tests 51/51 pass; API typecheck passes. Data-safety migration `20261205230000_clear_inherited_acting_seats` was added and applied locally; Render deployment will run it through `prisma migrate deploy`, clearing pre-release inherited lower seats so only explicit post-release assignments count as acting seats. Direct API verification proved an acting state seat can be removed and restored without losing the primary regional seat. Android emulator verification passed end-to-end against disposable local API: regional acting state saw both National Region and Lagos State under `Your territory`, filed Lagos State and National Region independently, incoming Victoria Island stayed read-only, dark/keyboard behavior passed, zonal ancestry did not expose state ownership, and branch users remained blocked. Evidence contact sheet: `/home/ubuntu/jnic-test-artifacts/c9-contact.jpg`. |

## Post-critical directorate production workflow

### Directorate report review workflow — status: Done

**Problem.** Directorate reports previously exposed only a basic queue and `Mark reviewed` action. Reviewers could not open a dedicated report detail, leave review notes, return work for correction, or audit correction/resubmission history; notifications did not deep-link to the exact report.

**Implemented outcome.** Template reports now support a production-grade review lifecycle:

- `RETURNED` report status plus append-only `TemplateReportReview` audit rows (`REVIEWED`, `RETURNED`, `RESUBMITTED`) with actor, note and timestamp.
- Backend-enforced detail access: submitter, current reviewer, prior actor, Resident Pastor or Senior Pastor only; unrelated roles receive a clean forbidden response.
- Reviewer actions: mark reviewed with optional note or return for correction with a mandatory correction note. Returning does not advance the report upward.
- Submitter correction lifecycle: returned reports become editable, correction fields are prefilled, resubmission records `RESUBMITTED`, status returns to `SUBMITTED`, and the original reviewer chain is notified again.
- Notifications include `templateReportId` and `/directorate-report/<id>` deep-link metadata; mobile notification routing opens the exact report detail rather than the generic reports tab.
- Mobile UX: `Needs my review` is the first operational section in Directorate duties; cards show template, directorate, period, scope and submitter. The dedicated detail screen shows metadata, exact answers, correction banner, review trail and fixed bottom actions. Returned submissions explicitly say `Correction requested — tap to fix and resubmit`.
- Quarterly council reviewed-count logic treats `RETURNED` reports as still unreviewed.

**Migration.** `packages/database/prisma/migrations/20261205233000_directorate_review_workflow/` adds the `RETURNED` enum value, `TemplateReportAction`, review table, indexes and cascade foreign keys. It was applied locally. Production requires backend deployment so `prisma migrate deploy` runs it.

**Validation.** Backend tests 56/56 pass, including unit coverage for mandatory return notes, audit creation, submitter-only correction, resubmission lifecycle and forbidden detail access. API and mobile typechecks pass. Direct API lifecycle verification passed: submit → director queue/detail → return with note → submitter correction/resubmit → director review/final audit. Android emulator verification passed end-to-end using disposable local accounts `deskhead@test.local` and `director@test.local`: director inbox/detail/actions, mandatory correction note, keyboard-safe return sheet, returned banner/trail, desk-head editable correction and keyboard handling, resubmission, director final review, dark-theme readability, and clean zonal access denial. Focused regression confirmed `Needs my review` ordering and immediate validation-error clearing.

**Evidence.** Contact sheet `/home/ubuntu/jnic-test-artifacts/dr-contact.jpg`; final audit `/home/ubuntu/jnic-test-artifacts/dr-final-audit-trail-light.png`; dark detail `/home/ubuntu/jnic-test-artifacts/dr-detail-dark.png`; access denial `/home/ubuntu/jnic-test-artifacts/dr-zonal-access-denied.png`; regression ordering `/home/ubuntu/jnic-test-artifacts/drreg-needs-review-ordering.png`; validation clearing `/home/ubuntu/jnic-test-artifacts/drreg-validation-clears.png`.

## Production infrastructure blocker

### Render free-plan cold start and database expiry — status: Accepted temporary testing limitation

**Problem.** Production API availability is not yet production-grade because `render.yaml` declares the API web service and Postgres database on Render `free` plans. Render's own documentation says free instances must not be used for production applications. Free web services spin down after 15 minutes without inbound traffic and take about one minute to spin back up; free Render Postgres databases expire 30 days after creation unless upgraded.

**Observed evidence (2026-12-05).** While Davies's preview app showed `Can't reach the server`, direct checks showed `/health` repeatedly timing out even though the service later became warm and returned 200. After warming, the exact Davies production account logged in successfully and `/dashboard/pastor` returned 200 in roughly 0.5–1.2 seconds. This rules out the preview channel, localhost baking, account permissions, and the Home dashboard endpoint as the root cause.

**Required outcome before real production launch.** Production API and database must run on always-on paid Render compute plans or equivalent always-on infrastructure. Minimum current Render compute guidance: web service `0.5c-512mb` (about $7/month) and Postgres `0.1c-256mb` (about $6/month), before any workspace/platform fees, bandwidth, storage, or future scaling. Mobile retry improvements are only mitigation, not a substitute for always-on production infrastructure.

**Davies decision (2026-12-05).** Remain on the free plan while the product is still in testing; upgrade after the production-ready feature set is complete. Until then, cold starts after idle periods are an accepted testing limitation. This decision does not close the production-readiness blocker; it explicitly defers it.

**Mobile mitigation already shipped.** Preview OTA `9e54b52a` added bounded timeouts and automatic retries for safe GET requests. Preview OTA `f633f61c` extends the retry window and distinguishes a slow/waking server from a true offline-device failure. Preview OTA `0ca0f7c4` retries login during cold starts and avoids expiring local sessions merely because refresh networking failed. Preview OTA `3220afcd` removes stale native API-url fallback resolution. These reduce user-facing failures but cannot remove the approximately one-minute free-plan cold start.

## Post-critical directorate routing defect

### Unit-to-desk report routing — status: Implemented locally, pending backend deployment

**Problem.** Davies requested a live production routing test on 2026-12-05: a Member/coordinator of the Missions Directorate Follow-up Unit outside Ugep should submit a report and the Follow-up Desk Head should receive it. The test account was placed in JNIC Akpabuyo, Zone 2, Cross River State (Ikom is in Zone 1), assigned as coordinator of the Follow-up Unit, activated, and used to submit Weekly Service Unit Report `2026-W49` (`cmxb0igvy004lcm4irs9b9k6s`).

**Defect exposed.** The report reached the correct Follow-up and Discipleship desk head because the legacy backend notified every Missions desk head, but the same broad routing also exposed it to Dave Peter, the unrelated Evangelism and Outreach desk head. The data model had no parent-desk relationship on `BranchUnitType`, and unit reports were created with `deskId: null`, so exact desk routing/enforcement was impossible.

**Implemented correction.** `BranchUnitType.deskId` is now required and explicitly mapped for all 34 seeded unit types. Unit submissions copy the parent desk onto `TemplateReport.deskId`; review queues, report-detail authorization and reviewer notifications are restricted to that desk. A desk head in another desk can no longer open or act on the report. Directorate leadership still receives the report after desk review.

**Data migration.** `20261205230029_unit_type_desk_routing` backfills every existing unit type and existing unit report. `20261205230525_cleanup_misrouted_unit_report_notifications` removes legacy notifications sent to non-owning desk heads, including the incorrect broad-routing artifact produced by this production test once deployed. `20261205230237_normalize_truncated_index_names` only normalizes PostgreSQL-truncated index names created by earlier migrations.

**Validation.** Backend tests 58/58 pass, including exact parent-desk notification routing and wrong-desk access denial. Database/API typechecks pass. Local migration and seed verification show zero unmapped unit types and zero unit reports without desks. This fix is backend-only; no mobile UX/OTA change is required. Production behavior remains unfixed until the backend branch is merged/deployed and migrations run.
