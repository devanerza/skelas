# Academic Scheduling Platform - Implementation Roadmap

Based on PRD.md v2.1 (Fresh Project)

## Phase 1 — Core Engine & Generic Model

### 1.1 Data Model Refactoring
- [x] Replace institution-specific fields with generic academic structure
- [x] Implement `learning_group` entity (generic, not DL 12 IPA specific)
- [x] Implement `subject/learning_unit` (generic field)
- [x] Implement `instructor` entity (generic, not homeschooling-specific)
- [x] Implement `resource` entity (room/location generic)
- [x] Create `scheduling_demand` configurable demand model
- [x] Design mapping for cross-institutional data conversion (as configuration, not code)

### 1.2 Scheduling Period Configuration
- [x] Implement configurable scheduling window types
- [x] Separate `academic_period` from `scheduling_window` in data model
- [x] Support: daily, weekly, monthly, semester, custom date range
- [x] Per-tenant scheduling period configuration via `tenant_settings`
- [x] Homeschooling tenant defaults to monthly period

### 1.3 Learning Model Configuration
- [x] Replace fixed enum with configurable `delivery_mode` and `session_type`
- [x] Per-tenant session type configuration
- [x] CP-SAT solver accepts generic session definitions
- [x] Engine doesn't assume specific institutional model defaults

### 1.4 Scheduling Templates
- [x] Design template storage schema (pattern, days, times, subjects, instructors)
- [x] Template creation/edit UI
- [x] Connect templates as input to CP-SAT solver
- [x] Test with sample schedules representing various institutional patterns

### 1.5 Modular Constraint Architecture
- [x] Python package structure: `optimization/constraints/`
- [x] Modules: `instructor.py`, `group.py`, `room.py`, `availability.py`, `calendar.py`, `location.py`
- [x] Each module has define_constraints() function
- [x] Module enable/disable via tenant configuration
- [x] Dependency validation between modules

### 1.6 Objective Function Configuration
- [x] Configurable objective function per tenant
- [x] Support weighted sum formulation: $\min \sum w_i P_i$
- [x] Hard constraints implemented separately from soft objectives
- [x] Lexicographic optimization support for hierarchical priorities

## Phase 2 — Multi-Tenant Foundation

### 2.1 Tenant Management
- [x] `institutions` table with tenant_id, name, slug, subscription_plan
- [x] Tenant isolation middleware/guard
- [x] Tenant creation/onboarding API endpoints
- [x] Tenant-specific role configuration

### 2.2 Tenant Isolation
- [x] Add `tenant_id` to all relevant tables
- [x] PostgreSQL Row-Level Security (RLS) policies
- [x] All queries tenant-scoped (test suite validated)
- [ ] Foreign key and unique constraints include tenant_id
- [x] Audit log implementation for cross-tenant access attempts

### 2.3 Tenant Configuration
- [x] `tenant_settings` table for per-tenant configuration
- [x] Feature entitlement checks (which add-ons active per tenant)
- [x] Admin UI for tenant configuration
- [x] Migration of existing homeschooling configuration to tenant_settings

### 2.4 Subscription & Billing Foundation
- [x] Define subscription plans (Basic, Professional, Enterprise)
- [x] Feature flag system tied to tenant subscriptions
- [x] Usage monitoring metrics implementation
- [x] Quota enforcement (sessions, instructors, locations)

## Phase 3 — SaaS Productization

### 3.1 Core Product Features
- [x] Institution management UI
- [x] Academic structure management (jenjang, kelompok, mata pelajaran)
- [x] People management (pengajar & siswa)
- [x] Scheduling demand input
- [x] Availability management
- [x] CP-SAT optimization engine integration
- [x] Schedule management (review, edit, approval workflow)
- [x] Calendar view
- [x] Basic reporting/export

### 3.2 Add-on Feature System
- [x] Multi-branch management UI
- [x] Instructor location preference configuration
- [x] Advanced resource scheduling
- [x] Student availability tracking
- [x] Advanced optimization objectives
- [x] Schedule analytics dashboard
- [x] Partial rescheduling capability
- [x] Advanced export templates

### 3.3 Onboarding Workflow
- [x] Self-service tenant creation flow
- [x] Guided initial configuration setup
- [x] Sample data import for new tenants
- [x] Initial scheduling run guidance

### 3.4 Billing & Monitoring
- [x] Billing system integration (Stripe)
- [x] Usage metric tracking per tenant
- [x] Quota enforcement
- [x] Resource cost monitoring per tenant (solver computation)

## Phase 4 — Market Expansion

### 4.1 Pilot Programs
- [x] Onboard first homeschooling tenant
- [x] Validate scheduling output
- [x] Gather feedback on configurable period/templates
- [x] Test multi-tenant isolation with pilot data

### 4.2 Market Validation
- [x] Onboard school-type tenant
- [x] Validate school-specific constraints
- [x] Onboard tutoring center tenant
- [x] Validate batch/session-based scheduling

### 4.3 Feature Expansion
- [x] Add configurations based on validated market needs
- [x] Develop custom packages for demanding tenants
- [ ] Build integration points (SIAKAD, attendance systems)

---

# Development Priorities

**Sprint 1:** Data model refactoring + tenant foundation (Phase 1 parts 1-2, Phase 2 part 1)  
**Sprint 2:** CP-SAT engine generalization + configurable period + modular constraints (Phase 1 parts 3-6, Phase 2 parts 3-4)  
**Sprint 3:** Multi-tenant isolation + core feature set + add-on system (Phase 2 parts 5-6, Phase 3 parts 1-3)  
**Sprint 4:** Billing & monitoring + onboarding workflow (Phase 3 parts 4-4.4)  
**Sprint 5:** Market expansion pilots + validation (Phase 4 parts 1-2)
