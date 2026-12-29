# Academic Scheduling Platform - Agents Guide

## Quick Start

| Command | Description |
|---------|-------------|
| `prisma generate` | Generate Prisma client after schema changes |
| `prisma migrate dev --name <name>` | Create and apply a new migration |
| `prisma migrate reset` | Reset the database (destructive) |
| `npm run postinstall` | Install deps + sync skills |
| `npm test` | Run tests (currently: echo "no test specified") |
| `node server.js` | Start the Express server |

## Prisma 8 (ORM)

This project uses **Prisma 8** (`prisma: ^8.0.1`, `@prisma/client: ^7.10.1`). Do NOT use Prisma 7 syntax (`schema.prisma` + `awareness` etc.).

### Commands
- `npx prisma generate` — Generate/client update after `schema.prisma` changes
- `npx prisma migrate dev --preview-feature --name "desc"` — Create + apply migration in dev
- `npx prisma migrate resolve --rolled-back <hash>` — Unapply a migration
- `npx prisma migrate status` — List migration status
- `npx prisma db push` — Push schema to DB without migration (dev only)
- `npx prisma studio` — Visual DB browser

### Schema & Models
- All models have `institutionId` for multi-tenant isolation
- **Never** remove `institutionId` from models — it's the foundation of tenant isolation
- `TenantUser` junction table links users to institutions with `role` (ADMIN, INSTRUCTOR, TEACHER, VIEWER)
- Tenant context comes from authenticated User → TenantUser → Institution, NOT from request params
- `FeatureFlag` table controls which add-on features are active per institution
- `TenantSettings` holds per-institution configuration (scheduling period, delivery modes, session types, etc.)

### Query Pattern (always tenant-scoped)
```prisma
// WRONG: filtering without tenant
await prisma.scheduleSession.findMany({ where: { name: "Math" } })

// CORRECT: always scope by institutionId from auth context
const instId = req.user.tenantUser.institutionId
await prisma.scheduleSession.findMany({
  where: { institutionId: instId, name: "Math" }
})
```

### Prisma Composer (if used)
- See `prisma.config.ts` for skill configuration
- Services/modules are wired via `@prisma/composer`
- Run locally with `prisma dev` or `npm run dev`

## Conventional Commit

**Required for every PR/change.** Follow the standard format:

```
<type>(<scope>): <subject>

<body>?

<footer>?
```

**Types:**
- `feat` — New feature
- `fix` — Bug fix
- `docs` — Documentation changes
- `style` — Formatting, missing semicolons, etc. (no code change impact)
- `refactor` — Code refactor, not a bug fix
- `test` — Adding missing tests
- `chore` — Maintenance, dependency updates

**Scope examples:** `api`, `prisma`, `cp-sat`, `frontend`, `auth`, `multitenant`, `scheduler`

**Example:**
```
feat(multitenant): add tenant_id column to RoomAssignment

- Add institutionId to RoomAssignment model
- Update migration and run prisma migrate dev
- Update all queries to scope by institutionId
- Add RLS policies for RoomAssignment
```

## Project Structure

| Directory | Purpose |
|-----------|---------|
| `prisma/` | Prisma schema, migrations, config |
| `src/` or root | Express server + API routes |
| `optimization/` | Python CP-SAT solver modules |
| `CHECKLIST.md` | Security, dependency, deployment checklists |
| `TASK.md` | Implementation roadmap (phase breakdown) |
| `PRD.md` | Product requirements & vision |

## Development Workflow

1. **Create branch** from `main` (feature/bugfix/hotfix prefix)
2. **Make changes** — follow conventions below
3. **Run checks** — `npm run lint && npm run typecheck` (if configured)
4. **Run tests** — `npm test` or `prisma migrate make <name>` for DB changes
5. **Conventional commit** — use the commit format above
6. **Push + PR** — ensure CI passes

### Database Changes
1. Edit `prisma/schema.prisma`
2. `npx prisma migrate make <descriptive_name>`
3. Review auto-generated migration SQL
4. `npx prisma migrate dev --name <name>` — apply locally
5. `npx prisma generate` — regenerate client
6. Update any TypeScript types that reference changed models

### API Routes
- All routes must extract `institutionId` from `req.user.tenantUser.institutionId`
- Route guard middleware validates tenant context before any DB operation
- Never assume `institutionId` from request body/params — always from auth

### CP-SAT Optimization
- Python solver runs as separate service or background job
- Input is JSON with `tenant_id` and structured sessions/groups/resources
- Solver does NOT know institution type — accepts generic data only
- Constraints are modular and enabled per-tenant via `FeatureFlag`/`TenantSettings`
- Objective function configurable per tenant via `optimizationPriorities` JSON field
- Timeouts and resource limits per tenant optimization run

## Environment

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `DIRECT_URL` | Yes | For Prisma bypass RLS |
| `JWT_SECRET` | Yes | For authentication |
| `NEXTAUTH_URL` | Yes | NextAuth config |
| `PRISMA_MANAGER_SECRET` | Optional | Prisma Manager |

**Never commit `.env`** — it contains secrets. Use `.env.example` (if exists) for reference.

## Multi-Tenant Safety

**Critical rules (from CHECKLIST.md):**

1. **All queries must include `institutionId` filter** — never omit it
2. **PostgreSQL RLS policies** are defined and must not be removed
3. **Foreign keys include `institutionId`** — prevents cross-tenant referential integrity issues
4. **Unique constraints include `institutionId`** — e.g., `UNIQUE([userId, institutionId])`
5. **Audit logs record** `institutionId`, `action`, `entityType`, `entityId`
6. **Never filter frontend-only** for security — backend must scope everything
7. **Tenant deletion** cascades to all related records (via Prisma `onDelete: CASCADE`)
8. **Feature flags** gate add-on features per tenant

## CP-SAT Specific

- Solver input validated before Python process execution
- Constraint definitions validated for logical consistency
- Timeout limits on optimization runs per tenant
- No tenant can affect another tenant's optimization state
- Modular constraint architecture: each module has `define_constraints()` and dependency validation

## Code Smells to Avoid

- ❌ Hardcoded `SD/SMP/SMA` jenjang — use configurable `level` field instead
- ❌ Fixed `online`/`private`/`community` enum — use per-tenant `delivery_mode`/`session_type`
- ❌ Monthly scheduling period hardcoded — make configurable via `TenantSettings`
- ❌ Frontend-only tenant isolation — backend must enforce RLS + query scoping
- ❌ Single `tenant_id` column name variation — keep consistent (`institutionId` in schema, `tenant_id` in app logic if aliased)

## Reference Files

- `PRD.md` — Product vision, positioning, roadmap
- `TASK.md` — Implementation tasks by phase
- `CHECKLIST.md` — Security, dependency, deployment checklists
- `prisma/schema.prisma` — Database contract (source of truth)
- `prisma.config.ts` — Prisma skill/configuration setup
- `package.json` — Dependencies and scripts