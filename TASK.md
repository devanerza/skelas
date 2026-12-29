# Academic Scheduling Platform - Implementation Roadmap

Based on PRD.md v2.1 (Fresh Project)

## Phase 1 — Core Engine & Generic Model

### 1.1 Data Model Refactoring
- [ ] Replace institution-specific fields with generic academic structure
- [ ] Implement `learning_group` entity (generic, not DL 12 IPA specific)
- [ ] Implement `subject/learning_unit` (generic field)
- [ ] Implement `instructor` entity (generic, not homeschooling-specific)
- [ ] Implement `resource` entity (room/location generic)
- [ ] Create `scheduling_demand` configurable demand model
- [ ] Design mapping for cross-institutional data conversion (as configuration, not code)

### 1.2 Scheduling Period Configuration
- [ ] Implement configurable scheduling window types
- [ ] Separate `academic_period` from `scheduling_window` in data model
- [ ] Support: daily, weekly, monthly, semester, custom date range
- [ ] Per-tenant scheduling period configuration via `tenant_settings`
- [ ] Homeschooling tenant defaults to monthly period

### 1.3 Learning Model Configuration
- [ ] Replace fixed enum with configurable `delivery_mode` and `session_type`
- [ ] Per-tenant session type configuration
- [ ] CP-SAT solver accepts generic session definitions
- [ ] Engine doesn't assume specific institutional model defaults

### 1.4 Scheduling Templates
- [ ] Design template storage schema (pattern, days, times, subjects, instructors)
- [ ] Template creation/edit UI
- [ ] Connect templates as input to CP-SAT solver
- [ ] Test with sample schedules representing various institutional patterns

### 1.5 Modular Constraint Architecture
- [ ] Python package structure: `optimization/constraints/`
- [ ] Modules: `instructor.py`, `group.py`, `room.py`, `availability.py`, `calendar.py`, `location.py`
- [ ] Each module has define_constraints() function
- [ ] Module enable/disable via tenant configuration
- [ ] Dependency validation between modules

### 1.6 Objective Function Configuration
- [ ] Configurable objective function per tenant
- [ ] Support weighted sum formulation: $\min \sum w_i P_i$
- [ ] Hard constraints implemented separately from soft objectives
- [ ] Lexicographic optimization support for hierarchical priorities

## Phase 2 — Multi-Tenant Foundation

### 2.1 Tenant Management
- [ ] `institutions` table with tenant_id, name, slug, subscription_plan
- [ ] Tenant isolation middleware/guard
- [ ] Tenant creation/onboarding API endpoints
- [ ] Tenant-specific role configuration

### 2.2 Tenant Isolation
- [ ] Add `tenant_id` to all relevant tables
- [ ] PostgreSQL Row-Level Security (RLS) policies
- [ ] All queries tenant-scoped (test suite validated)
- [ ] Foreign key and unique constraints include tenant_id
- [ ] Audit log implementation for cross-tenant access attempts

### 2.3 Tenant Configuration
- [ ] `tenant_settings` table for per-tenant configuration
- [ ] Feature entitlement checks (which add-ons active per tenant)
- [ ] Admin UI for tenant configuration
- [ ] Migration of existing homeschooling configuration to tenant_settings

### 2.4 Subscription & Billing Foundation
- [ ] Define subscription plans (Basic, Professional, Enterprise)
- [ ] Feature flag system tied to tenant subscriptions
- [ ] Usage monitoring metrics implementation
- [ ] Quota enforcement (sessions, instructors, locations)

## Phase 3 — SaaS Productization

### 3.1 Core Product Features
- [ ] Institution management UI
- [ ] Academic structure management (jenjang, kelompok, mata pelajaran)
- [ ] People management (pengajar & siswa)
- [ ] Scheduling demand input
- [ ] Availability management
- [ ] CP-SAT optimization engine integration
- [ ] Schedule management (review, edit, approval workflow)
- [ ] Calendar view
- [ ] Basic reporting/export

### 3.2 Add-on Feature System
- [ ] Multi-branch management UI
- [ ] Instructor location preference configuration
- [ ] Advanced resource scheduling
- [ ] Student availability tracking
- [ ] Advanced optimization objectives
- [ ] Schedule analytics dashboard
- [ ] Partial rescheduling capability
- [ ] Advanced export templates

### 3.3 Onboarding Workflow
- [ ] Self-service tenant creation flow
- [ ] Guided initial configuration setup
- [ ] Sample data import for new tenants
- [ ] Initial scheduling run guidance

### 3.4 Billing & Monitoring
- [ ] Billing system integration (Stripe)
- [ ] Usage metric tracking per tenant
- [ ] Quota enforcement
- [ ] Resource cost monitoring per tenant (solver computation)

## Phase 4 — Market Expansion

### 4.1 Pilot Programs
- [ ] Onboard first homeschooling tenant
- [ ] Validate scheduling output
- [ ] Gather feedback on configurable period/templates
- [ ] Test multi-tenant isolation with pilot data

### 4.2 Market Validation
- [ ] Onboard school-type tenant
- [ ] Validate school-specific constraints
- [ ] Onboard tutoring center tenant
- [ ] Validate batch/session-based scheduling

### 4.3 Feature Expansion
- [ ] Add configurations based on validated market needs
- [ ] Develop custom packages for demanding tenants
- [ ] Build integration points (SIAKAD, attendance systems)

---

# Development Priorities

**Sprint 1:** Data model refactoring + tenant foundation (Phase 1 parts 1-2, Phase 2 part 1)  
**Sprint 2:** CP-SAT engine generalization + configurable period + modular constraints (Phase 1 parts 3-6, Phase 2 parts 3-4)  
**Sprint 3:** Multi-tenant isolation + core feature set + add-on system (Phase 2 parts 5-6, Phase 3 parts 1-3)  
**Sprint 4:** Billing & monitoring + onboarding workflow (Phase 3 parts 4-4.4)  
**Sprint 5:** Market expansion pilots + validation (Phase 4 parts 1-2)