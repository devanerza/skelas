# Academic Scheduling Platform - Checklists

Based on PRD.md v2.0

## Security Checklist

### 1. Tenant Isolation
- [ ] All database queries include `tenant_id` filter
- [ ] PostgreSQL Row-Level Security (RLS) policies defined for all tenant-scoped tables
- [ ] Tables with `tenant_id`: institutions, student_groups, instructors, schedule_sessions, locations, location_rooms, instructor_locations, instructor_location_preferences, tenant_users, audit_logs
- [ ] Foreign key constraints include `tenant_id` to prevent cross-tenant referential integrity issues
- [ ] Unique constraints include `tenant_id` + business field (e.g., UNIQUE(tenant_id, name))
- [ ] No shared primary keys across tenants

### 2. Authentication & Authorization
- [ ] Tenant context derived from authenticated user session, NOT from request parameters
- [ ] JWT or session middleware extracts tenant_id from user profile
- [ ] Role-based access control per tenant (tenant_users table maps users to roles per tenant)
- [ ] Permission middleware validates tenant scope before any data operation
- [ ] Password policy enforced (min length, complexity, rotation)

### 3. Input Validation & Sanitization
- [ ] All incoming JSON validated against Zod/Joi schemas per endpoint
- [ ] `tenant_id` cannot be overridden by client in any request
- [ ] Schedule session data validated against tenant's academic level/configuration
- [ ] CP-SAT input sanitized - reject malformed constraint definitions
- [ ] URL parameters validated and sanitized

### 4. Data Segregation
- [ ] Export functions (CSV, PDF) filtered by tenant_id
- [ ] File storage paths include tenant_id (no shared storage buckets)
- [ ] Cache keys include tenant_id prefix
- [ ] Background jobs have tenant_id in payload
- [ ] Audit logs record: user_id, tenant_id, action, timestamp, affected records

### 5. CP-SAT Security
- [ ] Solver input validated before Python process execution
- [ ] Constraint definitions validated for logical consistency
- [ ] Timeout limits on optimization runs per tenant
- [ ] Resource limits (memory/CPU) per tenant optimization
- [ ] No tenant can affect another tenant's optimization state

### 6. Admin & Superuser Safety
- [ ] Admin actions still tenant-scoped (superuser cannot bypass tenant isolation)
- [ ] Tenant deletion cascade removes all related data
- [ ] No "master tenant" that can access all data unless explicitly designed
- [ ] API rate limiting per tenant endpoint

## Dependency Checklist

### 1. Core Dependencies
- [ ] Next.js 14+ (App Router) for frontend
- [ ] Prisma ORM with PostgreSQL adapter
- [ ] Python 3.11+ with OR-Tools CP-SAT
- [ ] PostgreSQL 14+ with pgcrypto extension (for RLS)
- [ ] Node.js dependencies: express, zod, bcryptjs, jsonwebtoken
- [ ] Python dependencies: ortools, fastapi (if using Python API), pydantic

### 2. Version Pinning
- [ ] package.json has exact versions (no wildcards for major deps)
- [ ] requirements.txt with pinned versions
- [ ] Prisma schema version compatible with installed prisma CLI
- [ ] OR-Tools version compatible with Python version

### 3. Optional but Recommended
- [ ] Redis for cache/rate limiting
- [ ] Stripe API key for billing (if implementing monetization)
- [ ] SendGrid or similar for email notifications
- [ ] Docker for containerized deployment

### 4. Development Dependencies
- [ ] TypeScript config for both Node and Python
- [ ] ESLint + Prettier configured
- [ ] Python linting: black, flake8, mypy
- [ ] Test frameworks: jest/vitest (Node), pytest (Python)

## Deployment Checklist

### 1. Environment Configuration
- [ ] `.env` file with all required variables:
  - DATABASE_URL (postgresql://user:pass@host:port/db?schema=public)
  - DIRECT_URL (for Prisma bypass RLS)
  - JWT_SECRET
  - NEXTAUTH_URL
  - STRIPE_SECRET_KEY (if applicable)
  - Any API keys for integrations
- [ ] No sensitive data in version control
- [ ] Environment-specific configs (development, staging, production)

### 2. Database Migration
- [ ] Prisma migration history tracked in repo
- [ ] Migration 001: Create initial tables (institutions, users, etc.)
- [ ] Migration 002: Add tenant_id columns to all existing tables
- [ ] Migration 003: Add RLS policies
- [ ] Migration 004: Create unique constraints with tenant_id
- [ ] Migration rollback tested
- [ ] Seed data for default tenant setup

### 3. Application Setup
- [ ] Dockerfile for Node.js application
- [ ] Dockerfile for Python optimization service (or combined app)
- [ ] Docker Compose orchestration (db, api, optimizer)
- [ ] Health check endpoints (/api/health, /api/ready)
- [ ] Log aggregation configuration

### 4. Cloud Infrastructure
- [ ] PostgreSQL instance (Supabase, Aiven, or self-hosted on VM)
- [ ] Domain name configured with SSL/TLS certificate
- [ ] CDN for static assets (if any)
- [ ] Backup strategy for database
- [ ] Monitoring/alerting (Sentry, Datadog, or basic health checks)

### 5. CI/CD Pipeline
- [ ] GitHub Actions or similar CI/CD setup
- [ ] Lint step on every PR
- [ ] Test step (unit + integration)
- [ ] Build step for both Node and Python
- [ ] Deploy step to staging environment
- [ ] Manual approval for production deployment

### 6. Pre-Deployment Validation
- [ ] Run security scan (npm audit, safety check for Python)
- [ ] Database connection test from application container
- [ ] CP-SAT solver test with sample data (homeschooling scenario)
- [ ] Multi-tenant isolation test: create two tenants, verify data separation
- [ ] Performance test: scheduling optimization with realistic data volume
- [ ] Rollback procedure documented and tested

### 7. Post-Deployment
- [ ] Initial tenant onboarding flow tested end-to-end
- [ ] First scheduling optimization run verified
- [ ] Admin user creation and role assignment verified
- [ ] Backup restoration procedure verified
- [ ] Monitoring dashboards active and watching key metrics