# Progress Tracker

Update this file whenever the current phase, active feature, or implementation state changes.

## Current Phase

**Phase 7 — Hardening week 1 (in progress)**

Phase 6 monthly summaries remain on-demand (BullMQ cron still deferred). Week 1 production hardening: report visibility, reassign RBAC, fail-closed boot, auth throttle, Helmet/CSP, hashed onboarding tokens, DB health check.

## Mobile (post-MVP track)

Sibling Expo app at `/home/davies/jnic-mobile` — primary weekly-reporting client for all
pastor roles, plus Admin / Lead Pastor HQ workflows. Reuses NestJS Bearer JWT API; not
part of Phases 0–7 completion criteria. Web `/reports/*` remains a desktop fallback.

| Milestone | Status |
| --------- | ------ |
| M0 — Scaffold, SecureStore auth, EAS/dev-client, role gate | Done |
| M1 — Pastors (onboard / reassign / deactivate) | Done |
| M2 — Org tree + create | Done |
| M3 — LP summary approvals + summaries browser | Done |
| M4 — Polish + EAS ship docs | Done (docs); Expo Go is primary device test path; EAS native build optional |
| M5 — Pastor access + weekly submit | Done |
| M6 — Zone/state review + forward | Done |
| M7 — National weekly + feedback | Done |

Testing: physical device via **Expo Go** + `npm run start:tunnel` (WSL); EAS Simulator deferred (waitlist). Fixed Metro circular import (`org-assignment` → `index` → `Role`) by extracting `Role` to `packages/types/src/role.ts`. Native UI pass: immersive navy auth, grouped lists, custom home/profile heroes, shared mobile primitives (not web-card chrome).

## Scope Decisions

| Decision | Value |
| -------- | ----- |
| Foundation | Greenfield Turborepo in `jnic_management` |
| Admin vs HQ Admin | **Same role** (`ADMIN`) |
| Lead Pastor | Separate role above Admin — org approvals + national summary sign-off |
| Hierarchy | Branch → Zone → State → HQ |
| Admin Staff | Removed — only pastors (+ platform ADMIN) use JNLOP |
| Dual-scope pastors | STATE/ZONAL pastors may optionally have one home `branchId` for weekly submit |
| Currency | NGN default; `currency` field stored on finance records |
| Multi-branch pastors | 1:1 for MVP |
| Report cutoff | Sunday week end; missed flag Monday 23:59 Africa/Lagos |
| No-service note | Required free-text reason when weekly totals are all zero |
| UX reference | `rokswood-hive-web` shell (patterns only); `jubilee-nation` for report forms only |

## Phase Completion Checklist

| Phase | Item | Status |
| ----- | ---- | ------ |
| 0 | Context files (`AGENTS.md`, `context/*`) | Done |
| 0 | Turborepo scaffold (`apps/web`, `apps/api`, packages) | Done |
| 0 | Docker Compose (Postgres + Redis) | Done |
| 0 | Prisma base schema + initial migration | Done |
| 0 | `pnpm build` passes | Done |
| 0 | API deployed to Render (`GET /health`) | Done |
| 0 | Web status page (localhost:3000) | Done |
| 1 | Auth + onboarding (Epic 1) | Done |
| 2 | Org structure + LP approvals | Done |
| 3 | Profiles + pastor directory (Epic 2) | Done |
| 4 | Weekly reports + attendance + finance | Done |
| 5 | Hierarchy views + feedback | Done |
| 6 | Monthly aggregation + LP summary approval | In progress |
| 7 | Hardening, tests, deploy | Week 1 in progress |

## Current Goal

Production-readiness critical territorial flows, tracked in `context/production-readiness-critical-flows.md`. Work proceeds one item at a time and an item is complete only after backend/frontend validation plus end-to-end Android emulator verification. Phase 7 week 1 hardening remains in parallel as deployment/hosting work; next after the critical flows: Week 2 hosting (paid API/DB, Vercel, Resend domain, Cloudinary) and Week 3 smoke e2e / UAT.

## Milestone Status

| Phase | Status |
| ----- | ------ |
| **0 — Context & Scaffold** | **Complete** |
| **1 — Auth + Onboarding** | **Complete** |
| **2 — Org + LP Approvals** | **Complete** |
| **3 — Profiles** | **Complete** |
| **4 — Weekly Reports** | **Complete** |
| **5 — Hierarchy + Feedback** | **Complete** |
| **6 — Monthly Aggregation** | **In progress** |
| **7 — Hardening** | **Week 1 in progress** |

## Test accounts

Zonal/state pastor credentials for mobile UI testing — see `context/test-accounts.md`. Run
`DATABASE_URL=<render> pnpm db:provision-test-pastors` to create ACTIVE accounts on production.

## Open questions

| Question | Status |
| -------- | ------ |
| Pastor Home → branch overview dashboard (trends + month snapshot; report nudge only) | Done — `GET /dashboard/pastor` + mobile overview Home |
| Zonal pastor Home → zone overview (nudge, KPIs, exceptions, trend, month snapshot) | Done — `zoneAttendanceTrend` + `zoneMonth` on dashboard API; mobile `ZoneActionNudge` / `ZoneHomeMetrics` |
| State pastor Home → state overview (nudge, forwarded KPIs, zones waiting, trend, month snapshot) | Done — `stateAttendanceTrend` + `stateMonth` on dashboard API; mobile `StateActionNudge` / `StateZoneAttention` |
| State pastor home branch on onboard | Done — mobile onboard offers an optional home branch in the selected state |
| Branch without a zone | Done — `Branch.stateId` required, `zoneId` optional |
| Feedback replies on report threads | Done — `POST /reports/:id/feedback` accepts `replyToId`; branch pastors can reply when addressed |

## Completed

### Mobile pastor chat (2026-09-22)

- Floating chat button opens `/messages` with unread badge
- Private chats, zone rooms, and state rooms backed by new chat tables
- Pastors directory message icon starts a direct chat
- Text messages deliver in real time over Socket.IO (`/chat` namespace)
- Delivered and read receipts on thread bubbles and chat list (single / double muted / double green ticks)
- Chat list shows receipt ticks when the last message was sent by you; live updates via `chat:receipt`
- Direct chat header shows the peer's profile picture from `conversation.peer`
- Group chats show each sender's profile picture beside their name and messages
- Membership syncs from org assignment on inbox load

### Weekly no-service reason (2026-09-22)

- Marking “No service this week” requires a free-text note (3–500 chars)
- API rejects all-zero reports without `noServiceNote`; clears the note when totals are non-zero
- Note shown on mobile/web report detail and submit receipt

### Pastor church directory (2026-09-22)

- State, zonal, and branch pastors have a Pastors tab listing every active pastor
- Filters are a sheet for role, state, zone, and branch, plus search by name, email, or phone
- Tapping a row opens `/directory/[id]` with contact, phone (tap to call), and branch address
- `GET /users/pastors/:id` loads a single pastor for all directory roles
- Admin onboard, reassign, and deactivate stay on the admin Pastors tab

### HQ growth analytics (2026-09-22)

- Admin and Lead Pastor Growth tab compares this week with the previous week
- States are ordered with the weakest attendance change first, with the state pastor named
- Opening a state lists branches by how much their attendance and giving moved

### Admin report drill-down (2026-09-22)

- National reports list every state, zone, and branch, including ones that have not forwarded
- Admin and Lead Pastor can open a submitted branch report before the rollup is forwarded
- State pastors still see branch rows only after the zone forwards
- National attendance and finance totals still count forwarded rollups only

### HQ home branch coverage (2026-09-22)

- Admin home report count includes every branch, including new branches and branches with no zone
- Forwarded national drill-down still hides branch rows until the zone and state forward

### Pastor detail (2026-09-22)

- Admin pastor detail uses `/pastors/[id]` with contact, assignment, branch address, and admin actions
- Pastor-facing detail is `/directory/[id]` (read-only + message)

### Mobile profile screen (2026-09-21)

- Profile tab matches Home light-shell patterns: centered hero, overline sections, `SurfaceCard` rows
- `ProfileHero` with role badge, assignment summary, and camera badge for photo upload
- Account card (`email`, `phone`, member since) loaded via `GET /users/me`
- Assignment card reflects role hierarchy and dual-scope home-branch footnote
- App shortcuts: Notifications, Weekly reports, Library (pastors), Pastors (Admin), Summaries (LP)
- Profile photo upload: presign → Cloudinary POST → `PATCH /users/me/profile-picture` (`expo-image-picker`)

### State pastor overview Home (2026-09-21)

- Home matches zonal overview: action nudge, this-week KPIs from forwarded zones, zones
  still waiting, six-week attendance trend, and month snapshot
- Trend counts only zones that have forwarded that week
- Dual-scope state pastors keep personal branch blocks below the state overview
- Reports tab stays the review and forward-to-HQ surface

### Pastor branch overview Home (2026-09-21)

- `GET /dashboard/pastor` composes branch insights, month snapshot, zone/state summaries,
  and notifications in one round-trip
- Mobile pastor Home is overview-first: compact report nudge, this-week KPIs, attendance
  trend, month snapshot, and recent activity; submit/edit stays on Reports
- Notifications bell (top-right) + full `/notifications` list with mark-read

### Mobile pastor reporting UX pass (2026-09-21)

- Weekly submit is a ritual: Sunday-default day picker, Naira grouping, live totals,
  no-service guard, confirm sheet, and a success receipt
- Nested Weekly screens hide the tab dock; switching back to Weekly always opens this week
- Review lists lead with missing/late branches; forward confirms coverage
- Status copy is pastoral (Sent / Waiting / Late / With zonal pastor)
- Gold CTAs use navy text for contrast; Home role badge no longer truncates
- `GET /users/me` and login include assigned state/zone/branch names (after API deploy);
  Home, Weekly, and Profile also show the branch from this week’s report so names work
  against the current production API
- Nested submit no longer calls `dismissAll` (that threw `POP_TO_TOP` on web tabs)
- Web `/reports/*` fallback matches confirm, totals, exceptions, and labels
- Pastor dock is **Home · Reports · Library · Profile** (light system tab bar, gold active);
  Library is an upcoming HQ sermons/books shelf; pastor Home uses a light Peloton-inspired
  greeting + this-week featured card

### Mobile pastor reporting M5–M7 (2026-09-20)

- Opened the Expo app to every `ACTIVE` role; HQ-only unavailable is no longer the pastor happy path
- Added a role-aware Weekly tab for submit/edit, zone/state review with confirmed forward, HQ national drill-down, and non-blocking feedback
- Pastor Home composes this-week report/zone/state status plus notifications (deep-link to a report when `metadata.reportId` is present)
- Lifted weekly/zone/state/national/feedback DTOs into `@repo/types`; web remains a desktop fallback
- Mobile TypeScript `--noEmit` passes

### Premium mobile screen rollout + Android navigation (2026-09-20)

- Extended the Home command-center language across Pastors, Organisation, Approvals,
  Summaries, Profile, Login, unavailable, and not-found routes
- Added shared premium hero/surface/state/search/month/status/sheet primitives and semantic
  pressed, focus, accessibility, loading, error, and empty behavior
- Android hardware Back now closes guarded form sheets first, returns non-Home root tabs to Home,
  and retains normal platform exit behavior on Home
- Onboarding, reassignment, and organisation-create sheets block dismissal while submitting and
  confirm before discarding entered data
- Validation: mobile TypeScript, IDE diagnostics, Admin route visual smoke, modal close behavior,
  and 150% browser scaling

### Premium mobile HQ home (2026-09-20)

- Added shared `HqDashboardResponse` contract and RBAC-protected `GET /dashboard/hq`
  aggregate for Admin / Lead Pastor
- Preserved forward-gated reporting coverage and non-forward-gated national attendance trends
- Rebuilt Expo home as a role-aware operations command center with weekly health, compact KPIs,
  priority actions, six-week trend, and persisted notification activity
- Added first-load skeleton, retry, last-good refresh handling, pull-to-refresh, accessible chart
  summary, 44px targets, profile-image avatar fallback, and focused API tests
- Validation: mobile TypeScript, API typecheck/build/tests, and 360×640 Expo web visual smoke

### Mobile M0–M3 scaffold (sibling `jnic-mobile`)

- Expo Router app with SecureStore JWT session, refresh client, JNIC tokens
- Role gate: ADMIN / LEAD_PASTOR full tabs; other roles → web-only screen
- Pastors: list/search/status filters, onboard, resend, reassign, deactivate
- Org: hierarchy tree + create state/zone/branch
- Approvals (LP): pending national monthly approve; Summaries month browser (HQ)
- EAS `development` profile + README; **Expo Go + tunnel** is the primary physical-device path from WSL (no Android Studio)
- Types via Metro watch on `jnic-management/packages/types/src` (no enum duplication)

### Phase 7 week 1 hardening (2026-08-13)

- Zone/state report drill-down: dual-scope and hierarchy viewers can open in-scope reports (submitter-only lock limited to `BRANCH_PASTOR`)
- Reassign DTO/service restricted to `ONBOARDABLE_ROLES`; last active Admin cannot be deactivated
- Production boot fails closed (JWT secret strength, https `WEB_ORIGIN`/`WEB_APP_URL`, `RESEND_API_KEY`)
- `@nestjs/throttler` 5/min on login, refresh, logout, onboarding validate/complete; `RolesGuard` is a global `APP_GUARD`
- Helmet on API; Next.js security headers + CSP; onboarding tokens hashed SHA-256 at rest
- `GET /health` pings Postgres; seed refuses default passwords when `NODE_ENV=production`
- `pnpm` typecheck on touched packages
- Render migrate: baseline existing schema into `_prisma_migrations` before `migrate deploy` (fixes P3018 `NotificationType already exists`)
- Production seed creates only the admin when `SEED_ADMIN_PASSWORD` is set (demo pastors skipped unless `SEED_DEMO_USERS=true`)

### Summaries page redesign (2026-07-14)

- Redesigned `/summaries` — filter bar with month picker, scope drill-down (Admin/LP), and Summary / By state / Weekly tabs
- URL-synced filters (`month`, `year`, `scope`, `stateId`, `view`)
- API: optional `scopeType`/`scopeId` on `GET /summaries/monthly`; `scopeOptions` + `coverage` in response
- State table: search, sort, click-through to state scope
- `pnpm build` passes

### Pastor reassign UI + monthly summaries (2026-07-14)

- **US-1.3 reassign UI** — `ReassignPastorSheet` on `/admin/pastors`; active pastors only; reuses org selectors + `PATCH /users/:id/reassign`
- **US-3.6 monthly summaries** — `SummariesModule` with on-demand compute from weekly reports
  - `GET /summaries/monthly?month=&year=` — scoped branch/zone/state/HQ views
  - `GET /summaries/monthly/pending-approval` + `POST /summaries/monthly/:id/approve` — Lead Pastor national sign-off
  - Web `/summaries` (month picker, totals + weekly breakdown) and `/approvals/summaries`
  - Nav: Monthly Summaries (pastor roles + Admin/LP); Summary Approvals (LP only)
- **Deferred:** BullMQ `compute-monthly-summaries` cron (on-demand on list for now)
- `pnpm build` passes

### Admin dashboard overview redesign (2026-07-13)

- `/dashboard` for `ADMIN` and `LEAD_PASTOR` — live overview with org and weekly reporting KPIs
- **Attendance trend** (12-week multi-line chart) + **Finance by state** (stacked horizontal bars + summary table)
- `GET /reports/national/analytics` — aggregates all branch weekly reports (not forward-gated)
- Week picker drives chart anchor week; `recharts` + JNIC chart tokens
- Trimmed redundant panels (org list, notifications, quick actions) to prioritize charts
- Other roles keep role-scoped shortcut cards on `/dashboard`
- `pnpm build` passes

### Admin organisation page redesign (2026-07-13)

- `POST /org/states` and `POST /org/zones` — admin direct create (no LP approval)
- Redesigned `/admin/org` — premium header, expandable hierarchy panel, slide-over create flows
- Cascading state → zone selectors on branch/zone forms; pastor assignment stays on `/admin/pastors`
- Org Approvals nav item removed (legacy `/approvals/org` route retained)
- `pnpm build` passes

### Cascading bundle report flow (2026-07-13)

- `HierarchyWeeklyRollup` entity — zone/state bundles with `IN_REVIEW` / `FORWARDED` / `STALE`
- `POST /reports/zone/:weekOf/forward` — zonal pastor forwards zone report to state
- `POST /reports/state/:weekOf/forward` — state pastor forwards state report to HQ
- Visibility gated: state sees branches only after zone forward; HQ sees states only after state forward
- Late branch submissions mark parent rollup `STALE`; re-forward pushes updates upward
- Removed auto-advance-on-view; status progresses on explicit forward
- Web: forward CTAs on zone/state pages; rollup status badges; national empty state
- `pnpm build` passes

### Phase 5 feedback threads + notifications (2026-07-13)

- `POST/GET /reports/:id/feedback` — scoped by report visibility; Zonal/State/LP/Admin can leave feedback
- In-app `Notification` records + `GET /notifications`, `PATCH /notifications/:id/read`
- Email notification to report submitter via Resend (dev-safe when unconfigured)
- `FeedbackThread` on report detail sheet (zone/state/national) and submit page (read-only for submitters)
- Header notification bell with unread badge
- `pnpm build` passes

### Dual-scope pastor onboarding + remove ADMIN_STAFF (2026-07-13)

- Removed `ADMIN_STAFF` role from Prisma, shared types, API, web, and docs
- `packages/types/src/org-assignment.ts` — shared org FK rules + `canSubmitWeeklyReports`
- API validates/normalizes org assignments on onboard + reassign
- Onboard UI: optional home branch for State/Zonal pastors
- Weekly submit gated by `branchId` + pastor role (dual-scope supported)
- Seed: `zonal@jnic.org` dual-scope with `branchId` on VI Main Campus
- `pnpm build` passes

### Phase 5 state + national reports (2026-07-12)

- `GET /reports/state/summary` — zones with branch drill-down, state totals, missed flags
- `GET /reports/national/summary` — states → zones → branches for Lead Pastor / Admin
- Status progression chain: Zonal → `ZONE_REVIEWED`, State → `STATE_REVIEWED`, HQ → `HQ_REVIEWED`
- Web `/reports/state` and `/reports/national` with week picker, summary stats, detail sheet
- Seed: `state@jnic.org` (State Pastor, Lagos State)
- `pnpm build` passes

### Phase 5 zone reports (2026-07-12)

- Missed submission logic — computed at query time (Monday 23:59 Africa/Lagos)
- `GET /reports/zone/summary` — branch rows, aggregates, missed/pending flags
- Status progression — zonal pastor viewing report advances `SUBMITTED` → `ZONE_REVIEWED`
- Web `/reports/zone` — summary stats, branch table, detail sheet
- Seed: `zonal@jnic.org` + `branch@jnic.org` with org assignments
- `pnpm build` passes

### Phase 4 weekly report submit (2026-07-12)

- Shared week utilities in `@repo/types` (Africa/Lagos, Sunday week end)
- NestJS `reports` module — create/list/get/update weekly reports
- Atomic create: `WeeklyReport` + `Attendance` + `Finance` in one transaction
- RBAC: pastors with `branchId` (`STATE_PASTOR`, `ZONAL_PASTOR`, `BRANCH_PASTOR`); branch-scoped access
- Edit lock when `status !== SUBMITTED`; only original submitter can edit
- Web `/reports/submit` — unified attendance + finance form (jubilee-nation layout)
- Nav + dashboard link for branch submitters
- `pnpm build` passes

### Profile pictures → Cloudinary (2026-09-21)

- Replaced Cloudflare R2 with Cloudinary signed direct uploads
- API returns `uploadUrl`, `key` (public_id), `apiKey`, `timestamp`, `signature`
- Web and mobile POST multipart to Cloudinary, then `PATCH /users/me/profile-picture`
- Delivery URLs use face-crop + auto format/quality transforms

### Phase 3 profile pictures (2026-07-12)

- NestJS `files` module — presigned upload (`POST /files/profile-picture/presign`)
- `PATCH /users/me/profile-picture` — save `profilePicUrl` after upload
- `/profile` page — account details, center-crop upload, default avatar fallback
- Nav: Profile link for all roles; header avatar + profile menu item
- `pnpm build` passes

### Phase 3 onboard slide-over (2026-07-10)

- Onboard pastor form moved to slide-over on `/admin/pastors` (removed from sidebar)
- Premium sectioned form: personal details + role/org assignment
- `/admin/onboard` redirects to `/admin/pastors?onboard=1`

### Phase 3 pastors directory (2026-07-10)

- `GET /users/pastors` — paginated directory with org joins, filters, summary counts
- Premium `/admin/pastors` — table + card views, filter bar, resend/deactivate actions
- Nav: Users → Pastors; `/admin/users` redirects to `/admin/pastors`

### Phase 3 shell (2026-07-10)

- Rokswood-style app shell — white collapsible sidebar, top header, role-filtered nav
- shadcn/ui primitives: `Button`, `Avatar`, `DropdownMenu`
- Updated `context/ui-context.md` — Rokswood shell reference, JNIC gold primary
- All authenticated pages migrated to new `DashboardShell`

### Phase 2 (2026-07-10)

- NestJS `org` module — tree, branch CRUD, change-request propose/approve/reject
- RBAC: Admin for org CRUD; Lead Pastor for approvals
- Seed: Lagos State → Victoria Island → VI Main Campus; Lead Pastor (`lead@jnic.org`)
- Web: `/admin/org`, `/approvals/org`, org selectors on onboard form
- `pnpm build` passes

### Phase 1 (2026-07-10)

- JWT auth (login, refresh, logout) with `RefreshToken` table
- Admin onboarding API — create pending user, 48h token, Resend email (sync)
- Onboarding validate/complete endpoints with auto-login
- Users API — `GET /users/me`, `GET /users`, deactivate
- Global `JwtAuthGuard` + `@Public()` + `RolesGuard`
- Seed admin user (`admin@jnic.org`)
- Web: `/login`, `/onboard/[token]`, `/dashboard`, `/admin/onboard`, `/admin/users`
- `pnpm build` passes

**Deferred from Phase 1 spec:** BullMQ email queue.

### Onboarding email service (2026-07-12)

- Upgraded `EmailService` — Resend + React Email template (nexgen pattern)
- JNIC-branded onboarding invite with gold CTA, 48h expiry notice, dev link fallback
- `pnpm --filter @repo/api test:email` script for manual delivery tests

### Phase 0 (2026-07-10)

- Turborepo monorepo: `apps/web`, `apps/api`, `packages/database`, `packages/types`, `packages/typescript-config`
- `docker-compose.yml` — Postgres 16 + Redis 7
- Prisma schema — User, State, Zone, Branch, OrgChangeRequest, WeeklyReport, Attendance, Finance, Feedback, MonthlySummary, Notification
- Initial migration: `packages/database/prisma/migrations/20260710120000_init/`
- Shared enums in `@repo/types` (Role, UserStatus, ReportStatus, etc.)
- NestJS API with `GET /health` on port 4000
- Next.js 15 web with JNIC design tokens and API status page on port 3000
- `.env.example`, root `README.md` with dev instructions
- API deployed to Render via `scripts/render-build.sh`

### Context (2026-07-10)

- Full `context/` file set + `AGENTS.md` + `.cursor/rules/jnlop-core.mdc`

## Next Up

1. Phase 7 week 2 — paid API/DB host, Vercel web, Resend domain, Cloudinary env, backups
2. Phase 7 week 3 — smoke e2e, httpOnly cookies (or documented XSS risk), docs/UAT
3. Phase 6 — BullMQ monthly aggregation cron (still deferred)

## Feature Unit Queue (Phase 5)

| Order | Unit | Status |
| ----- | ---- | ------ |
| 0 | Missed submission flags (query-time) | Done |
| 1 | Zone summary API + status progression | Done |
| 2 | `/reports/zone` page | Done |
| 3 | State summary + `/reports/state` | Done |
| 4 | National summary + `/reports/national` | Done |
| 5 | Feedback API + UI | Done |

## Architecture Decisions

- Context files follow unifycomply pattern (`AGENTS.md` + `context/` folder)
- Lead Pastor approval workflow via `OrgChangeRequest` entity *(legacy — direct org create superseded)*
- `packages/types` is single source for shared enums between web and API
- API `tsconfig.build.json` is standalone (does not inherit broken `baseUrl` from shared nestjs config)
- Web fonts use system stack in Phase 0 (no `next/font` Google fetch at build time)
- New states/zones/branches created directly by Admin (legacy LP approval workflow retained in API only)

## Open Questions

| # | Question | Status |
| - | -------- | ------ |
| 1 | Resend vs AWS SES for email | Resolved: Resend |
| 2 | Railway vs Render for API hosting | Open — decide at Phase 7 |

## Session Notes

- 2026-07-10: Plan confirmed — greenfield Turborepo; Admin = HQ Admin; Lead Pastor above Admin
- 2026-07-10: Context files created
- 2026-07-10: API deployed to Render — build via `scripts/render-build.sh`, health check live
- 2026-07-10: Phase 1 auth + onboarding implemented; build passes
- 2026-07-10: Phase 2 org module + web pages started
- 2026-10-22: Exported `NotificationRecord`/`NotificationListResponse` from `@repo/types` (needed by jnic-mobile); fixed `apps/web` type errors failing `next build`/Vercel — `RollupInfo.status` uses shared `RollupStatus` enum, `AuthUser`/`UserRecord` declare `stateName`/`zoneName`/`branchName`, `ZoneReportsSection` uses shared `RollupInfo`
- 2026-11-14: Monthly summary "return for changes" — `MonthlySummaryStatus.RETURNED` + `returnedById`/`returnedAt`/`returnNote` on `MonthlySummary` (migration `20261114220000_monthly_summary_returned`); `POST /summaries/monthly/:id/return` (Lead Pastor only, HQ scope, optional note, idempotent); `returnNote`/`returnedAt` surfaced in `listPendingApprovals` + `listMonthlySummaries`; web status badge "Returned for changes"; consumer: jnic-mobile approvals flow
- 2026-11-21: **Structure v2 — Slice A (Org & people) implemented.** Dual-line model landed end-to-end:
  - Roles: `LEAD_PASTOR` renamed to `SENIOR_PASTOR` (`ALTER TYPE ... RENAME VALUE`), `RESIDENT_PASTOR` + `REGIONAL_PASTOR` + `DISTRICT_PASTOR` added; HQ scope = `isHqPastor()` (SENIOR + RESIDENT); `ONBOARDABLE_ROLES` excludes SENIOR/ADMIN.
  - Territorial 5-tier: `Region` + `District` models; `State.regionId`, `Branch.districtId`; org tree returns `{regions, unassignedStates}` (state → zone → district → branch nesting); dashboard counts all tiers.
  - Directorate axis (data-driven): `Directorate` → `Desk` (head+deputy seats) → `BranchUnitType` → `ServiceUnit` (branch instance + coordinator); `DirectorateAssignment` seats a user in one directorate (`userId @unique`), office enum DIRECTOR → MEMBER.
  - `GET/POST /org/regions`, `GET/POST /org/districts` added; create state/branch accept `regionId`/`districtId` + pastor seats.
  - `GET /directorates` + `GET /directorates/:id` (HQ viewers read), admin CRUD for assignments (`POST/PATCH/DELETE /directorates/:id/assignments`) and service units (`POST /directorates/units`, `PATCH/DELETE /directorates/units/:id`); pastor list/detail gains `directorate` facet + `regionId`/`districtId`/`directorateId` filters.
  - Seed: National Region + all states attached; 10 directorates w/ desks, unit types, mandates from `context/directorates-seed.json` (extracted from the 10 directorate handbooks).
  - Web admin: `/admin/org` 5-level tree (region headers, district nodes, pastor seats, create sheets for all 5 levels); `/admin/directorates` directory + detail sheet (desks, units, member assignment); pastors directory: region/district/directorate filters + directorate facet on cards/table; onboard + reassign sheets: 5-tier cascade + title + directorate pick.
  - Migration: `20261121090000_structure_v2_org` (hand-written).
  - Still later slices (plan `context/structure-v2-plan.md`): B B1-weekly v2, C report-template engine (D1–D6), D B4/B5 consolidation, E HR layer.
- 2026-11-21: **Structure v2 — Slice B (B1 weekly report v2) implemented.** Reporting chain restructured per new org: Branch → District → Zone → State → Region → Senior/Resident Pastor; **ADMIN removed from report flow** (HQ_VIEW_ROLES, FEEDBACK_ROLES, forward notifications, mobile `isHqUser`).
  - `ReportStatus` gains `DISTRICT_REVIEWED` + `REGIONAL_REVIEWED` (migration `20261121110000_b1_v2_fields_routing`).
  - B1 fields: `Attendance` gains men/women/youth/midweek/visitors/converts/follow-ups/units/outreach (legacy adult/teenage/children columns kept as archive); `WeeklyReport` gains pastoralIssues/prayerRequests/nextWeekPlans; `MonthlySummary` gains totalMen/Women/Youth/Visitors/Converts.
  - Submit/update DTOs + mapper + web/mobile forms emit the new field set; forms group sections (Attendance / People & growth / Notes & plans / Finance); old `resolveNoServiceNote` totals switched to new keys.
  - Routing: `POST /reports/district/:weekOf/forward` (DISTRICT_PASTOR) upserts DISTRICT rollup + marks SUBMITTED→DISTRICT_REVIEWED, stales ZONE rollup, notifies zonal pastors. Zone forward now sweeps SUBMITTED+DISTRICT_REVIEWED. `POST /reports/region/:weekOf/forward` (REGIONAL_PASTOR) marks STATE_REVIEWED→REGIONAL_REVIEWED, notifies HQ viewers. State forward marks →STATE_REVIEWED and notifies regional pastors when the state sits in a region, else →HQ_REVIEWED + HQ notify (back-compat for un-regioned states). Unzoned state branches included in state rollup.
  - Visibility gates: DISTRICT_PASTOR sees own district's reports; ZONAL sees district branches only after district rollup forwards; REGIONAL sees state reports only after state rollup forwards; state view unchanged (zone gate).
  - `GET /reports/district/summary` + `GET /reports/region/summary` mirror zone/state summaries (per-level rollup gating).
  - Monthly aggregation writes the new totals alongside legacy; `mapSummaryTotals` returns men/women/youth/visitors/converts.
  - Web: submit form v2 sections, detail sheet + totals card show new split + notes blocks, zone page totals; summary tab shows new split.
  - Mobile: submit form v2 grouped sections + notes fields, district/region review sections with forward buttons, API client district/region calls, totals/home metrics show new split.
- 2026-11-21: **Skip-empty-level routing.** A level that doesn't exist or has no active pastor seated no longer blocks the chain: zone view gate skipped when a district is uncreated/unmanned, state gate likewise for zones, region gate for states. Forward sweeps only pull earlier-status reports from scopes whose next level is unmanned (zone forward leaves manned-but-unforwarded district branches alone; state forward picks up SUBMITTED from unzoned/unmanned-zone branches; region forward picks up SUBMITTED+/DISTRICT/ZONE_REVIEWED from unmanned states).

## Structure v2 — Slice C (2026-11-21)

- **Report-template engine**: `ReportTemplate` (code D1–D6 per directorate: level UNIT/DESK/DIRECTORATE/COUNCIL, cadence, dueDay, field list as JSON) + `TemplateReport` submissions. Migrations `report_templates` + `attendance_active_units`.
- **API `report-templates` module**: `GET /report-templates/mine` (templates submittable by the caller's seats), `POST :id/submit`, `GET review-queue`, `POST reports/:id/review`, `GET reports`. Routing: unit coordinator → desk heads (UNIT), desk heads → directorate officers (DESK), directorate officers → resident pastor (DIRECTORATE), directors → senior pastor (COUNCIL). Notifications at each hop.
- **Seed**: D1/D2 field lists per-directorate from `context/directorates-seed.json`; D3–D6 shared templates.
- **Units-active checklist**: B1 `unitsActive` now derives from ticked ServiceUnits (`activeUnitIds` on Attendance); number input remains the fallback when a branch has no chartered units. Web + mobile.
- **Mobile**: `/weekly/duties` screen — "Due from me" (generic template form), "Awaiting my review" queue, "My submissions". Entry card on the Weekly tab.

## Mobile admin — directorates (2026-11-21, jnic-mobile)

- Org tab gains a **Territory | Directorates** segment: the Directorates side lists all ten directorates (director, desk/unit/member counts) and pushes a detail screen.
- New `app/directorates/[id].tsx`: mandate, leadership roster, desks with heads, member list, and a "Branch units & coordinators" section (ADMIN sees all branches' units; BRANCH_PASTOR sees own branch's).
- ADMIN can assign/remove directorate seats (person search over `GET /users`, office chips, desk pick for desk offices) and set unit coordinators (`PATCH /directorates/units/:id`); branch pastors set coordinators on their own units via `GET /users/pastors?branchId=`.

## HR personnel authority (2026-11-21)

Per the governing documents, the HR directorate (not the admin) owns recruitment, deployment, and directorate assignments:

- New `RolesOrHrPersonnelGuard` (`apps/api/src/common/guards/hr-personnel.guard.ts`): allows a request when the caller's role matches `@Roles` metadata **or** they hold an HR personnel seat — HR directorate director, deputy director, secretary, or the desk head of "Recruitment and Deployment".
- Applied to: `POST/PATCH/DELETE /directorates/.../assignments`, `POST /onboarding/users`, `POST /onboarding/users/:id/resend`, `PATCH /users/:id/deactivate`, `PATCH /users/:id/reassign`, and `GET /users/pastors` (so HR members can pick people for seats/onboarding).
- `GET /users` (full account list) stays ADMIN-only; org-structure CRUD stays ADMIN-only — the admin is the Administration directorate's ICT desk, i.e. the platform operator.
- `GET /users/me` now returns `hrPersonnel: boolean` so clients can render HR powers.
- Mobile: `AuthUser.hrPersonnel`; directorate detail shows Assign seat / remove for HR personnel; Pastors screen gates Onboard / Resend / Reassign / Deactivate to admin-or-HR.

## Structure v2 — Slice D: Consolidation & council (2026-11-21)

- **B4 territory filing**: `MonthlySummary` gains `newChurches`, `welfareNote`, `plansNote`, `filedById`, `filedAt` (migration `20261121130000_b4_filing_fields`). `POST /summaries/monthly/:id/file` — only the scope's own pastor files (zone→ZONAL_PASTOR on that zoneId, etc.; HQ→senior/resident). Blocked on APPROVED summaries.
- **B5 quarterly council view**: `GET /summaries/quarterly?quarter&year` (SENIOR_PASTOR/RESIDENT_PASTOR) — quarter totals from HQ monthly summaries, per-month rows with filing state, territory filing checklist for the latest month, and directorate report counts grouped per directorate.
- **Submission-rate KPI**: `GET /summaries/monthly` items now carry `reportingRate` (branchesReporting/branchesTotal × 100) and `filing` metadata.
- **Reminders module** (`@nestjs/schedule`, server-local time): Mon 11:00 nudges branch pastors whose branch has no B1 for the current week; 3rd 09:00 nudges every seated directorate member for monthly D-forms; 7th 09:00 nudges zonal/state/regional pastors whose scope B4 is unfiled. Deduped per day via `REPORT_MISSED` notification title.
- **Mobile**: Summaries tab shows reporting rate + B4 filing state; eligible scope pastors get a "File B4" sheet (new churches, welfare note, plans). HQ users get a "Council" header link → `app/council.tsx` (quarter/year picker, quarter totals, month rows, territory filings, directorate report counts).

## Acting scope seats (2026-11-21)

- A user's `role` is their highest seat; any lower scope id they carry is an **acting seat**: a `REGIONAL_PASTOR` with `stateId` acts as that state's pastor (same for state→zone, zone→district).
- New `apps/api/src/common/scope-seats.ts` helpers (`zonalSeatId`, `stateSeatId`, `regionalSeatId`, `districtSeatId`, `seatRoles`) drive every scope gate: report visibility, zone/state summary + insights, B4 `fileMonthlySummary` ownership, monthly-summary filters (REGION added everywhere: scope matching, coverage, name resolution), and `scopeHasActivePastor` — an acting seat mans the scope for the skip-empty-level chain.
- Pastor dashboard serves REGIONAL_PASTOR and fills zone/state sections per held seat, so a dual-seated pastor sees each scope they serve; branch tables stay suppressed whenever a scope section exists.
- Convention: only populate a lower scope id when the person actually serves that scope.

## MEMBER role — directorate-only users (2026-11-21)

- `Role.MEMBER` added (types + Prisma enum migration `20261121220000_member_role`): a user with no territorial seat who belongs only to a directorate — e.g. a media-team member or a branch service-unit coordinator.
- Onboarding accepts MEMBER (HR/Admin): optional home branch (unit pin, not a pastoral seat), optional directorate seat with `office` chosen at onboarding (director → member) and optional `serviceUnitId` which sets the unit's `coordinatorId` — that is what surfaces the unit's D1/D2 templates under "Due from me". The unit's branch pins the member's whole org chain automatically.
- `validateOrgAssignmentStructure`: MEMBER requires nothing.
- Members appear in the people directory (`DIRECTORY_ROLES`) and can use chat (`MESSAGING_ROLES`).
- Template engine needed no change — it already keys off seats (unit coordinatorId + directorateAssignment office), not roles.
- Mobile: `MemberHome` (hero, my-directorate seat card, due-from-me templates, review-queue nudge, activity); MEMBER routed there from the home tab. Weekly screen drops the week picker for MEMBER. Onboard sheet gains MEMBER section: directorate, office, desk (for desk offices), free service unit.

## HR desk access fix — global RolesGuard (2026-11-21)

- `RolesGuard` is registered globally (`APP_GUARD`), so it enforced `@Roles` on every route before the method-level `RolesOrHrPersonnelGuard` could allow HR seats — MEMBER-role HR personnel got 403 on every HR endpoint. `RolesOrHrPersonnelGuard` is removed; the global `RolesGuard` now honors an `@AllowHrPersonnel()` marker (`allow-hr-personnel.decorator.ts`) by falling back to `isHrPersonnel` when the role check fails. Applied to the 11 HR routes: org tree/areas, users pastors/get/deactivate/reassign, directorate assignment create/update/delete, onboarding users/resend.

## Personnel moves audit trail + seat transfers (2026-11-22)

- `PersonnelMove` model (kind TERRITORY | SEAT | UNIT | STATUS) records who moved
  whom, from→to summary + detail JSON, optional note, actor. Migration
  `20261122010000_personnel_moves` is hand-written SQL (repo convention).
- `recordMove`/`territoryLabel`/`seatFacetLabel`/`unitFacetLabel` helpers in
  `apps/api/src/common/personnel-moves.ts`.
- Territory reassign, deactivation, directorate seat upsert/update/remove, and
  unit-coordinator changes all write audit entries; actors thread through
  `@CurrentUser`.
- `POST /directorates/:id/assignments/transfer` moves a seat between directorates
  in one audited step (plain upsert still refuses cross-directorate).
- `GET /users/:id/moves` returns a person's trail (admin + HR personnel).
- Mobile: optional "Move note" on reassign / assign-seat / coordinator sheets;
  seat assign auto-promotes to transfer on the 409 "already belongs" conflict;
  "Move history" action on the People roster opens `/moves`.

### Welfare + disciplinary case registers (2026-11-23)

- `PersonnelCase` (kind WELFARE|DISCIPLINE, status OPEN|RESOLVED|CLOSED, optional subject → User) + `/cases` API — open/list/update/resolve.
- Access: admin, HR leadership, and the matching desk head/deputy (`isHrCaseOfficer` — Pastoral Welfare and Care desk → WELFARE, Ethics/Conduct/Discipline desk → DISCIPLINE).
- `GET /cases/counts` returns non-identifying opened/closed/openNow per month — the numbers the D2-D6 fields ask for; names never leave the register.
- `GET /cases/my-registers` drives mobile visibility; HR desk section gains "Case registers" → `/cases` (kind tabs, this-month counts card, status filter, open/resolve/close).

### Appraisal records (2026-11-23)

- `PersonnelAppraisal` (period MID_YEAR|YEAR_END, year, subject → User, score 1-5, strengths/development/recommendation, draft vs submitted) + `/appraisals` API — upsert on (subject, period, year), list, update, counts.
- Access: admin, HR leadership, Records and Appraisal desk head/deputy.
- `GET /appraisals/counts` — non-identifying totals ("Appraisals completed" feeds D-report fields); `GET /appraisals/my-access` drives mobile visibility; `/appraisals` screen + HR desk entry.




### Reassignment parent-region correction (2026-12-05)

- Upward `regionId` input is ignored for lower primary territorial roles and derived from the selected state/zone/district/branch instead, preventing stale inherited regions from blocking cross-region reassignment.

### Mobile-first onboarding deep link (2026-12-05)

- Web onboarding now attempts the installed mobile app on phones and provides an explicit “Open in mobile app” fallback using `jnlop://onboard/<token>`.
- The HTTPS web form remains the fallback when the mobile app is not installed.

### Primary + acting territorial seats (2026-12-05)

- `User.role` remains the primary/highest office; explicit lower scope FKs are acting seats and may be cleared independently later.
- Resident Pastor is modeled as the Assistant General Overseer/HQ pastor above Regional Pastor. A resident pastor may carry explicit acting regional/state/zonal/district seats; no seat is inferred merely from ancestry.
- Org assignment resolution now strips unrequested lower acting seats across the hierarchy, so an acting district seat does not imply an acting zonal seat and a home branch does not imply intermediate seats.
- `RolesGuard`, report/summary/dashboard scope helpers, scope-seat queries, weekly-report submission with an assigned home branch, and chat room sync recognize resident pastors acting downward only when the explicit scope FK is present.
- Added unit coverage for resident without territory, resident + acting state, resident home branch, independent multiple lower seats, and non-implied intermediate seats.

### Home-branch scope fix (2026-12-04)

- Optional home branches no longer populate lower acting seats merely through branch ancestry: zonal pastors keep `districtId` null unless explicitly seated there, state pastors keep zone/district seats null unless explicitly seated, and regional pastors retain an optional `branchId` without lower seats.
- Added `apps/api/src/common/org-assignment.spec.ts` coverage for zonal/state/regional home branches and explicit acting seats.
- `RolesGuard` now honors acting scope seats for scope-pastor routes: a higher pastor carrying the relevant lower `districtId`/`zoneId`/`stateId` passes the coarse role gate, while the report service still enforces the exact scope. Added `apps/api/src/common/roles-guard.spec.ts`.
### Upward B4 review chain (2026-12-05)

- Monthly-summary visibility now follows the direct B4 chain: state pastors review child zonal filings, regional pastors review child state filings, and HQ/resident/senior users review regional filings plus ungrouped states.
- API responses explicitly classify each row as `own` or `incoming`; mobile groups Monthly reports into `Your territory` and `Incoming filings`, with read-only detail review sheets and no inappropriate filing action on incoming scopes.
- State/regional branch coverage now counts zone-less branches correctly.
- Backend tests 29/29 pass; API/mobile typechecks pass; Android emulator verification passed across zonal, state, regional and HQ accounts in dark/light themes. Detailed evidence: `context/production-readiness-critical-flows.md` item 3.

### Complete B4 management-document fields (2026-12-05)

- `MonthlySummary` now persists the complete pastor-authored B4 inputs: new members, outreach/church-planting narrative, pastor transfers/vacancies, personnel movement, structured welfare counts and notes, challenges, HQ support requests, confidential sensitive matters, and next-quarter plans.
- Mobile filing groups the inputs by purpose so the form remains understandable, keeps computed attendance/finance automatic, separates confidential matters, and reviews the same grouped content in detail sheets.
- Migration `20261205150000_complete_b4_fields`; backend tests 31/31 pass; API/mobile typechecks pass; full Android emulator filing/review verification passed. Detailed evidence: `context/production-readiness-critical-flows.md` item 4.

### Territorial escalation care queue (2026-12-05)

- Weekly pastoral issues and prayer/support requests now generate `TerritorialEscalation` work items automatically, including lazy backfill for legacy reports.
- Items route to the nearest manned district/zone/state/region/HQ level; only the owning territorial pastor can act, while HQ retains final-authority intervention. Branch owners and prior actors can follow outcomes read-only.
- Actions implemented: acknowledge, resolve with required note, close, and escalate upward with notification to the receiving level.
- Mobile Reports exposes a clear `Territorial care` entry and care queue with Open/Closed/All filters plus keyboard-safe action sheets.
- Migration `20261205170000_territorial_escalations`; backend tests 35/35 pass; API/mobile typechecks pass; Android emulator verification passed end-to-end. Detailed evidence: `context/production-readiness-critical-flows.md` item 5.

### Reporting follow-up lifecycle (2026-12-05)

- Added `ReportingFollowup` accountability rows for weekly B1 and monthly B4 filings, with due/late/acknowledged/escalated/closed lifecycle state and automatic closure when the required filing is submitted.
- Weekly deadlines use Monday 12:00 Africa/Lagos and monthly B4 deadlines use the 7th after month-end; lifecycle sync runs hourly and ownership routes to the next manned territorial supervisor.
- Follow-up owners can acknowledge, escalate upward with notification, or manually close only with an explanation; responsible pastors and prior actors retain read-only visibility while HQ retains final authority.
- Corrected reminder alignment: weekly reminders use the Sunday `weekOf` key and B4 reminders target the completed previous month. Monthly B4 filing is backend-blocked before month-end.
- Mobile Reports exposes a clear `Reporting follow-up` queue; Monthly reports default to the latest completed month, distinguish incomplete months, and hide premature filing actions.
- Migration `20261205190000_reporting_followup`; backend tests 42/42 pass; API/mobile typechecks pass; Android emulator verification passed end-to-end. Detailed evidence: `context/production-readiness-critical-flows.md` item 6.

### Quarterly council minutes and action tracking (2026-12-05)

- Added `CouncilMeeting` minutes and `CouncilAction` decisions/resolutions/follow-up assignments per quarter, with owners, deadlines, in-progress state, completion notes and completion actor tracking.
- Senior/Resident Pastor and the Administration Directorate director/secretary can record/manage council business; Regional Pastors and Directorate directors can view council material; assigned owners can progress or complete their own actions with a required completion note.
- B5 quarterly dashboard access now includes legitimate council participants instead of HQ-only users, while unauthorized roles remain backend-forbidden and mobile-hidden.
- Mobile Reports exposes a clear `Quarterly council` entry; the council screen combines the existing dashboard with minutes, owner/deadline action creation, quick deadline choices, and keyboard-safe completion flows.
- Migration `20261205210000_council_minutes_actions`; backend tests 46/46 pass; API/mobile typechecks pass; Android emulator verification passed end-to-end. Detailed evidence: `context/production-readiness-critical-flows.md` item 7.

### Annual territorial consolidation (2026-12-05)

- Added `/summaries/annual` scoped annual consolidation derived only from approved monthly summaries, never raw ad hoc totals.
- Zonal, State, Regional and HQ users receive their highest territorial scope; branch-only users are forbidden. Completed months only are included, with B4 filing compliance and approved-data counts made explicit.
- Mobile Reports exposes an `Annual consolidation` entry and a year-review screen with annual totals, quarterly picture, monthly detail, dark/light readable presentation and a conference-ready plain-text share export that excludes confidential notes.
- Backend tests 48/48 pass; API/mobile typechecks pass; Android emulator verification passed end-to-end. Detailed evidence: `context/production-readiness-critical-flows.md` item 8.

### Acting-seat operational integration (2026-12-05)

- B4 reminders now use seat-capable roles, so primary and acting zonal/state/regional seats are reminded consistently. A dual-seat pastor receives one notification listing each independent filing due; zonal ancestry is not mistaken for an acting state seat.
- Added regression coverage for acting-state filing, dual-seat own/incoming review visibility, and seat-aware reminder behavior. Backend tests are 51/51 passing.
- Added migration `20261205230000_clear_inherited_acting_seats`: on deployment it clears pre-release inherited lower scope ids that could otherwise be misread as acting seats. Real acting seats must be explicitly assigned after deployment.
- Production prerequisite: merge/deploy the backend branch to Render. `scripts/render-build.sh` runs `prisma migrate deploy`; no production deployment has been performed from this session.
- Android emulator verification passed end-to-end using a regional pastor with an acting Lagos State seat. Detailed evidence: `context/production-readiness-critical-flows.md` item 9.

### Directorate report review workflow (2026-12-05)

- Template reports now use a production-grade review lifecycle with `RETURNED` status and append-only `TemplateReportReview` audit rows for review, return and resubmission events.
- Backend adds guarded report detail, review/return and submitter resubmission endpoints. Return notes are mandatory; resubmission is limited to the original submitter and only while returned; unrelated users cannot read report detail.
- Mobile adds `/directorate-report/[id]` with metadata, exact submitted answers, correction banner, audit trail, keyboard-safe correction editing, fixed review actions, deep-link notification routing, and a first-position `Needs my review` inbox in Directorate duties.
- Migration `20261205233000_directorate_review_workflow`; backend tests 56/56 pass; API/mobile typechecks pass; Android emulator verification passed end-to-end. Detailed evidence: `context/production-readiness-critical-flows.md` directorate workflow section.

### User-friendly directorate report naming (2026-12-05)

- The management document uses descriptive report titles/routes; D1–D6 are internal template keys, not language users should need to understand. Mobile report surfaces now lead with user-facing names and route/purpose copy: Weekly/Monthly Service Unit Report, Monthly Desk Report, Monthly Directorate Report, Quarterly Council Review, and Annual Directorate Report.
- Due cards, review inbox, submissions, detail screens, home reporting ladders and submission sheets now show who sends the report to whom (for example `Unit Coordinator → Desk Head`) plus cadence/purpose instead of relying on D-codes.
- Seed template names and migration `20261205235900_friendly_directorate_report_names` align stored report names with the same user-facing terminology. Android emulator verification passed for director, desk-head and unit-coordinator accounts in light/dark themes.

### Directorate report-form prefill (2026-12-05)

- Report forms now prefill identity, scope and period metadata instead of asking users to re-enter what the system already knows. Weekly/monthly service-unit forms prefill branch/location, branch/unit, unit/week-ending, month and prepared-by; desk forms prefill desk/month and prepared-by name/date; directorate forms prefill directorate/month, quarter or year.
- Prefill remains editable, preserves user edits when switching scopes, and displays a short explanation so users know why the values are already present. Phone-aware prepared-by fields use the authenticated user's phone; date-aware variants use the current Lagos date.
- Backend auth/session payloads now retain `phone`, and report-template unit scopes expose unit, branch, branch address and state metadata needed for accurate prefill. Backend tests 56/56 pass; API/mobile typechecks pass; Android emulator verification passed for unit coordinator, desk head and director forms.

### Production infrastructure blocker: Render free-plan cold starts (2026-12-05)

- Investigated Davies's preview-app `Can't reach the server` report. Preview channel, production API URL baking, account permissions, and exact Home dashboard endpoint were ruled out.
- Direct production checks showed `/health` timing out while cold, then succeeding after repeated requests; once warm, Davies's exact login and `/dashboard/pastor` returned 200 quickly.
- `render.yaml` currently declares the web service and Postgres database as Render `free` plans. Render documentation says free instances are not for production: web services sleep after 15 idle minutes and take about one minute to wake; free Postgres databases expire after 30 days unless upgraded.
- Mobile mitigation shipped in preview OTAs `9e54b52a`, `f633f61c`, `0ca0f7c4` and `3220afcd`: bounded timeouts, automatic retries for safe GETs and login, preservation of local sessions across refresh-network failures, clearer waking-server copy, and removal of stale native API-url fallback resolution. This is mitigation only; production readiness requires always-on infrastructure.
- Davies decided on 2026-12-05 to keep Render free during testing and upgrade after the production-ready feature set is complete. Cold starts remain an accepted temporary testing limitation, not a closed production blocker.

### Directorate unit-to-desk report routing (2026-12-05)

- Davies's production routing test exposed a critical defect: unit reports were sent to every desk head in the directorate because branch unit types had no explicit parent desk. A Follow-up Unit report from JNIC Akpabuyo therefore notified both the correct Follow-up and Discipleship desk head and the unrelated Evangelism and Outreach desk head.
- `BranchUnitType` now requires `deskId`; every unit type is explicitly mapped to its parent desk in `context/directorates-seed.json`, with seed-time validation that the named desk exists. Unit submissions copy that parent desk onto `TemplateReport.deskId`.
- Desk-head review queues, report-detail permission checks and reviewer notifications are now restricted to the matching parent desk. Other desk heads in the same directorate can no longer open or act on the report; directorate leadership still receives the report after desk review as before.
- Migrations: `20261205230029_unit_type_desk_routing` backfills unit-type desks and existing unit reports; `20261205230237_normalize_truncated_index_names` normalizes PostgreSQL-truncated index names generated by earlier migrations; `20261205230525_cleanup_misrouted_unit_report_notifications` removes legacy notifications sent to non-owning desk heads.
- Validation: backend tests 58/58 pass, including exact parent-desk notification routing and wrong-desk access denial; database/API typechecks pass; local migration and seed verification show all 34 unit types mapped and no unit report without a desk.
