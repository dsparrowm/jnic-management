# Architecture Context

## Stack

| Layer | Technology | Role |
| ----- | ---------- | ---- |
| Monorepo | Turborepo | Shared types, coordinated builds |
| Frontend | Next.js 15 App Router + TypeScript | Dashboard UI, SSR where helpful; web reporting fallback |
| Mobile | Expo (React Native) at `/home/davies/jnic-mobile` | Primary weekly reporting client; HQ Admin/LP operations |
| Backend | NestJS (modular monolith) | REST API, RBAC guards, business logic |
| Database | PostgreSQL 16 | Relational org hierarchy and reports |
| ORM | Prisma (`packages/database`) | Schema, migrations, type-safe queries |
| Cache / Queue | Redis 7 + BullMQ | Sessions cache, background jobs |
| File storage | Cloudinary | Profile pictures (signed direct upload) |
| Auth | JWT (access + refresh) | Stateless API auth |
| Email | Resend | Onboarding links, feedback notifications |
| UI | Tailwind CSS 4 + shadcn/ui | Components and design tokens |
| Forms | React Hook Form + Zod | Web validation; class-validator on API |
| Data fetching | TanStack Query | Server state on web |

**Hosting (target):** Vercel (web) + Railway or Render (API, DB, Redis).

## Repository Layout

```
jnic_management/
├── apps/
│   ├── web/                    # Next.js 15 dashboard
│   │   ├── app/                # App Router routes
│   │   ├── components/         # UI, layout, feature sections
│   │   └── lib/                # API client, hooks, auth helpers
│   └── api/                    # NestJS application
│       └── src/
│           ├── auth/
│           ├── users/
│           ├── onboarding/
│           ├── org/
│           ├── reports/
│           ├── feedback/
│           ├── summaries/
│           ├── notifications/
│           └── files/
├── packages/
│   ├── database/               # Prisma schema + client export
│   ├── types/                  # Shared enums, DTOs, API contracts
│   └── eslint-config/          # Shared lint/tsconfig bases
├── context/                    # Agent context (this folder)
├── docker-compose.yml          # Postgres + Redis for local dev
├── turbo.json
└── package.json
```

## System Boundaries

```
┌─────────────────┐   ┌─────────────────┐
│   apps/web       │   │  jnic-mobile     │
│  web fallback    │   │  primary reports │
└────────┬─────────┘   └────────┬─────────┘
         │ REST / HTTPS (JWT)   │
         └──────────┬───────────┘
            ┌───────▼────────┐
            │   apps/api      │  ← RBAC guards, business rules, job producers
            └───┬───────┬─────┘
                │       │
        ┌───▼───┐ ┌─▼─────┐   ┌──────────────┐
        │Postgres│ │ Redis │   │  Cloudinary   │
        └────────┘ └───┬───┘   └──────────────┘
                       │
                ┌──────▼──────┐
                │ BullMQ jobs  │
                └──────────────┘
```

- **`apps/web`** owns routing, page composition, client state, and API client calls (HQ admin + reporting fallback)
- **`jnic-mobile`** is the primary weekly-reporting client for all pastor roles; HQ Admin/LP keep directory, org, and monthly approval tabs
- **`apps/api`** owns authorization, validation, persistence, and job enqueueing
- Global guards: `ThrottlerGuard` → `JwtAuthGuard` → `RolesGuard`. Public auth/onboarding endpoints are limited to 5 requests/minute. `GET /health` skips throttle and pings Postgres.
- **`packages/database`** owns Prisma schema and generated client — sole DB access path
- **`packages/types`** owns shared enums and report DTOs (`Role`, `ReportStatus`, weekly/zone/state/national/feedback contracts) used by web and mobile

## NestJS Modules

| Module | Responsibility |
| ------ | -------------- |
| `auth` | Login, JWT refresh, password set via onboarding token, guards, auth rate limits |
| `users` | Profile, deactivate, reassign, pastor directory |
| `onboarding` | Admin creates pending user, token, resend, email job |
| `org` | States, zones, branches; `OrgChangeRequest` workflow; `GET /org/areas` for directory filters |
| `reports` | Weekly report CRUD, status progression, edit lock, national analytics |
| `feedback` | Create/list feedback on reports |
| `summaries` | Monthly aggregation reads + HQ approval workflow |
| `notifications` | In-app list + email dispatch via queue |
| `files` | Cloudinary signed uploads for profile pictures |
| `dashboard` | Consolidated, role-aware HQ home data for the mobile command center |
| `chat` | Pastor inbox, direct/zone/state conversations, text messages, Socket.IO realtime |

## Core Data Model

### User

- `role`: `LEAD_PASTOR | ADMIN | STATE_PASTOR | ZONAL_PASTOR | BRANCH_PASTOR`
- `status`: `PENDING | ACTIVE | DEACTIVATED`
- `onboardingToken`, `onboardingTokenExpiry`
- Org FKs: `stateId`, `zoneId`, `branchId` (nullable per role)
- `createdById` → User (Admin who onboarded)
- `profilePicUrl`

### Org

- **State** — `name`, `statePastorId`
- **Zone** — `name`, `stateId`, `zonalPastorId`
- **Branch** — `name`, `stateId` (required), `zoneId` (optional), `address`, `branchPastorId`
- **OrgChangeRequest** — *(Legacy)* `type` (CREATE_STATE, CREATE_ZONE), `payload`, `status`
  (PENDING_LP_APPROVAL, APPROVED, REJECTED), `requestedById`, `reviewedById`. Retained for
  historical data; new org creates use direct `POST /org/states` and `POST /org/zones`.

### Reporting

- **WeeklyReport** — `branchId`, `serviceDate`, `weekOf`, `status`, optional `noServiceNote` (required when all totals are zero)
  (SUBMITTED → ZONE_REVIEWED → STATE_REVIEWED → HQ_REVIEWED), `submittedById`
- **Attendance** — `adultCount`, `teenageCount`, `childrenCount` (1:1 with report)
- **Finance** — `tithe`, `offering`, `other`, `currency` (default NGN)
- **Feedback** — `reportId`, `fromUserId`, `toUserId`, `message` (informational only)
- **MonthlySummary** — `scopeType` (BRANCH/ZONE/STATE/HQ), `scopeId`, `month`, `year`,
  attendance/finance totals; HQ scope includes `PENDING_LP_APPROVAL` status
- **Notification** — in-app + email queue payload

### HQ dashboard analytics

- `GET /reports/national/analytics?weekOf=&weeks=` — `ADMIN` and `LEAD_PASTOR` only
- Aggregates **all branch weekly reports** nationally (attendance + finance), regardless of zone/state forward status
- National summary list views (`/reports/national/summary`) remain forward-gated; charts use broader data for operational visibility
- `GET /dashboard/hq?weekOf=&weeks=` — consolidated mobile-friendly HQ home response
- Composes org, users, reports, summaries, and user-scoped notifications; pastor counts remain Admin-only while national approval counts remain Lead Pastor-only
- Compliance coverage preserves forward-gated national summary semantics; attendance trend preserves non-forward-gated analytics semantics

### Visibility Rule

No separate permissions table. Scope derived from user's role + org FKs.

Example: Zonal Pastor queries reports where `branch.zoneId = user.zoneId`.

Dual-scope STATE/ZONAL pastors may open their home-branch report without forward gating, and other reports in their zone/state according to rollup visibility.

Primary plus acting seats: `User.role` is the person's highest/current primary office. A higher pastor may explicitly carry lower scope FKs as acting seats (for example `RESIDENT_PASTOR` + `stateId`, or `REGIONAL_PASTOR` + `stateId`/`zoneId`). Those lower seats confer the corresponding scope authority only while the FK remains assigned; they can later be cleared independently, or the person can be reassigned so the former acting seat becomes primary. Lower seats are never inferred merely from home-branch or lower-scope ancestry.

`PATCH /users/:id/reassign` may only assign `ONBOARDABLE_ROLES` (not `ADMIN` or `LEAD_PASTOR`). The last active `ADMIN` cannot be deactivated.

## Background Jobs (BullMQ)

| Job | Trigger |
| --- | ------- |
| Send onboarding email | On user create / resend |
| Send feedback notification | On feedback create |
| Compute monthly summaries | Cron 1st of month + on-demand |
| Flag missed weekly submissions | Cron Monday EOD (Africa/Lagos) |

## RBAC Matrix (API-enforced)

| Action | Lead Pastor | Admin | State | Zonal | Branch |
| ------ | :---------: | :---: | :---: | :---: | :----: |
| Onboard / deactivate / reassign | ✗ | ✓ | ✗ | ✗ | ✗ |
| Approve org changes | ✓ | ✗ | ✗ | ✗ | ✗ |
| Approve national monthly summary | ✓ | ✗ | ✗ | ✗ | ✗ |
| Submit weekly report | ✗ | ✗ | ✓* | ✓* | ✓ |
| View national dashboard | ✓ | ✓ | ✗ | ✗ | ✗ |
| View state reports | ✓ | ✓ | ✓ (own) | ✗ | ✗ |
| View zone reports | ✓ | ✓ | ✓ | ✓ (own) | ✗ |
| Leave feedback | ✓ | ✓ | ✓ | ✓ | ✗ |

\* Dual-scope pastors only when `branchId` is assigned.

## Component Boundaries (Web)

- **App shell** — Sidebar (role-filtered nav), header, user menu
- **Container pages** — Fetch via TanStack Query; pass props to presentational sections
- **Presentational sections** — Stat cards, report tables, feedback thread; no direct fetch
- **API client** — `apps/web/lib/api/*` wraps fetch with JWT; no raw fetch in components

## State Model

- **Auth** — Access + refresh JWTs (Bearer). Refresh and onboarding tokens stored as SHA-256 hashes. Access/refresh still held in web `localStorage` (httpOnly cookies deferred). Rate limiting on public auth/onboarding. Production boot fails closed if JWT secret, `WEB_ORIGIN`, `WEB_APP_URL`, or `RESEND_API_KEY` are missing/weak.
- **Server state** — TanStack Query hooks in `apps/web/lib/hooks/`
- **Form state** — React Hook Form + Zod schemas colocated with forms
- **RBAC (web)** — Mirror API permissions for nav gating; API is source of truth

## Invariants

1. RBAC enforced in NestJS guards — UI hiding is not sufficient
2. Feedback never blocks report status progression
3. Weekly reports locked for edit once `status >= ZONE_REVIEWED`
4. Deactivated users cannot authenticate; historical data preserved
5. Org hierarchy changes for new states/zones require Lead Pastor approval
6. National `MonthlySummary` requires Lead Pastor approval before `APPROVED`
7. Components do not access Prisma directly — only `apps/api` via REST
8. Shared enums and DTOs live in `packages/types` — no duplication across apps
9. One feature unit per implementation step per `context/mvp-roadmap.md`
10. Do not import from `jubilee-nation` — UX reference only

## Local Development

```bash
docker compose up -d          # Postgres + Redis
pnpm install
pnpm db:migrate               # Prisma migrate (once scaffolded)
pnpm dev                      # turbo dev — web :3000, api :4000
```

Environment variables documented in `.env.example` (created during Phase 0 scaffold).
