# Skelas — Academic Scheduling Platform

Multi-tenant academic scheduling SaaS for schools, homeschooling groups, tutoring centers, and other learning organizations.

Skelas models academic structures generically — learning groups, subjects, instructors, locations, students, availability, and scheduling demand — then generates conflict-free schedules with a modular CP-SAT optimization engine.

## Features

- **Generic academic model** — no hardcoded institution type, level, delivery mode, session type, or scheduling period.
- **Configurable scheduling periods** — daily, weekly, monthly, semester, or custom ranges per tenant.
- **Modular CP-SAT solver** — enable/disable constraint modules per tenant:
  - `instructor` — assignment, no double-booking, workload balance
  - `group` — no overlapping sessions for a group
  - `room` — room assignment, capacity, no double-booking
  - `availability` — instructor and group availability windows
  - `calendar` — holidays and blackout ranges
  - `location` — instructor eligible locations and location preferences
- **Objective configuration** — weighted-sum penalties and lexicographic hierarchical priorities.
- **Multi-tenant isolation** — JWT auth with tenant context from `TenantUser`, all queries scoped by `institutionId`, audit logging of cross-tenant access attempts, PostgreSQL RLS policies.
- **Scheduling workflow** — demands, templates, solver runs, saved schedules, review/approve workflow, session editing with conflict detection, calendar view, CSV export.
- **Add-ons** — multi-branch locations, instructor location preferences, student availability, analytics dashboard, partial rescheduling, advanced optimization, advanced exports.
- **Onboarding** — self-service tenant registration, guided setup status, sample data presets for homeschooling, school, and tutoring tenants.
- **Billing & monitoring** — Basic/Professional/Enterprise plans, feature entitlements, quota enforcement, Stripe Checkout + webhook integration, solver usage and estimated compute cost tracking.
- **Admin UI** — lightweight single-page interface served at `/`.

## Tech Stack

- **API:** Node.js, TypeScript, Express 5, Zod
- **Database:** PostgreSQL with Prisma (`@prisma/client` + `@prisma/adapter-pg`; Prisma CLI via `prisma7`)
- **Solver:** Python 3, OR-Tools CP-SAT
- **Auth:** JWT + bcrypt
- **Billing:** Stripe (optional, via REST API + signed webhooks)

## Requirements

- Node.js 20+
- Python 3.11+
- PostgreSQL 14+

## Quick Start

### 1. Install dependencies

```bash
npm install
pip install -r requirements.txt
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/skelas_scheduling?schema=public
JWT_SECRET=change-me
PORT=3000
```

Optional billing variables:

```env
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
SOLVER_COST_PER_SECOND_USD=0.002
```

### 3. Prepare database

Create the database first (if it does not exist), then apply migrations and generate the Prisma client:

```bash
createdb skelas_scheduling
npx prisma7 generate
npx prisma7 migrate deploy
```

### 4. Build and run

```bash
npm run build
npm start
```

Open http://localhost:3000 for the admin UI.

Health check: `GET http://localhost:3000/api/health`

For development, `npm run dev` builds then starts the server.

## Testing

```bash
npm test
```

Runs:

- Python solver unit tests (`optimization/tests/`)
- Node API integration tests (`tests/api.test.js`)
- Pilot validation tests for homeschooling, school, and tutoring tenants (`tests/pilots.test.js`)

See `docs/PILOTS.md` for pilot coverage and manual validation checklist.

## API Overview

All tenant-scoped routes require `Authorization: Bearer <token>` and derive tenant context from the authenticated user.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Institution | `GET /api/institutions`, `PUT /api/institutions` |
| Tenant config | `GET /api/tenants`, `PUT /api/tenants/settings`, `PUT /api/tenants/feature-flags`, `GET /api/tenants/subscription`, `GET /api/tenants/usage`, `GET /api/tenants/audit-logs`, `GET/PUT /api/tenants/roles` |
| Academic | CRUD `/api/academic/groups`, `/subjects`, `/instructors`, `/locations`, `/students`; `/api/academic/learning-units` |
| Planning | `/api/planning/academic-periods`, `/scheduling-windows`, `/templates`, `/demands` |
| Availability | `/api/availability/instructors`, `/api/availability/students`, `/api/availability/locations/:id` |
| Optimization | `POST /api/scheduling/run`, `GET /api/scheduling/runs`, `GET /api/scheduling/runs/:id`, `POST /api/scheduling/reschedule` |
| Schedules | `/api/schedules`, `/:id`, `/:id/calendar`, `/:id/export`, session editing and approval |
| Add-ons | `/api/addons/instructors/:id/locations`, `/preferences`, `/branches`, `/analytics/overview`, `/exports/schedules/:id` |
| Onboarding | `GET /api/onboarding/status`, `POST /api/onboarding/sample-data` |
| Billing | `/api/billing/plans`, `/subscription`, `POST /checkout-session`, `POST /api/billing/webhook`, `GET /api/billing/monitoring/usage` |

## Solver Architecture

The Python solver is institution-agnostic. Input is plain JSON; output contains assignments. It can be called directly:

```bash
echo '{
  "tenant_id": "demo",
  "scheduling_window": {
    "start_date": "2027-01-04",
    "end_date": "2027-01-04",
    "days_of_week": [1],
    "start_time": "08:00",
    "end_time": "10:00",
    "slot_minutes": 60
  },
  "sessions": [{"id": "s1", "group_id": "g1", "duration_minutes": 60}],
  "instructors": [{"id": "i1"}],
  "groups": [{"id": "g1"}],
  "resources": [{"id": "r1", "type": "room"}]
}' | python3 -m optimization.cli
```

Constraint modules live in `optimization/constraints/`; each exposes `define_constraints(ctx)` and dependency metadata. Tenant settings select enabled modules, and dependency validation runs before solving.

## Project Structure

```
prisma/                 Prisma schema + migrations (including RLS policies)
src/
  config/               Subscription plans, constraint module metadata
  middleware/           Auth, tenant guards, feature/quota enforcement, errors
  routes/               REST API routes
  services/            Audit, solver invocation, Stripe
  utils/                JWT, HTTP errors
optimization/           CP-SAT solver package and modular constraints
public/                 Single-page admin UI
tests/                  Node API + pilot integration tests
docs/                   Pilot validation docs
```

## Subscription Plans

| Plan | Instructors | Locations | Sessions | Solver runs/month | Solver timeout |
|---|---:|---:|---:|---:|---:|
| Basic | 10 | 3 | 100 | 10 | 5s |
| Professional | 100 | 50 | 2,000 | 200 | 20s |
| Enterprise | 100,000 | 100,000 | 1,000,000 | 100,000 | 60s |

Add-on features are both plan-gated and tenant-flag-gated.

## Security Notes

- Tenant context always comes from the authenticated JWT + `TenantUser` lookup, never from request body/params.
- Cross-tenant record access returns `404` and writes an audit log entry.
- PostgreSQL RLS policies are applied in migration `20261230033000_rls_policies` for non-owner application roles using the `app.current_tenant_id` session setting.
- Never commit `.env`; use `.env.example` as reference.

## Documentation

- `PRD.md` — product requirements and vision
- `TASK.md` — implementation roadmap
- `CHECKLIST.md` — security and deployment checklist
- `AGENTS.md` — development conventions
- `docs/PILOTS.md` — pilot validation coverage
