# Academic Scheduling Platform - PRD

## 1. Product Overview

### 1.1 Product Vision
**Product:** Academic Scheduling Platform  
**Category:** Automated academic scheduling platform for educational institutions using constraint-based optimization.

**Core Problem:** Educational institutions need efficient, conflict-free scheduling of classes, instructors, and rooms while respecting complex constraints and preferences.

**Solution:** A platform that leverages operations research (CP-SAT) to generate valid schedules automatically, with configurable models that adapt to different institutional types.

### 1.2 Target Market
- Educational institutions scheduling academic activities
- Institutions with varying complexity levels (homeschooling, K-12, tutoring centers, course institutions)
- Organizations needing multi-location or single-location scheduling

### 1.3 Business Model
**Multi-tenant SaaS** - One application, shared infrastructure, isolated per-tenant data.

**Initial Focus:** Homeschooling institutions as the validation market  
**Future Markets:** K-12 schools, tutoring centers, course institutions, higher education

---

## 2. Product Positioning

### 2.1 Market Position
Academic Scheduling Platform - a generically designed scheduling engine that can serve multiple educational institution types through configuration, not hardcoded assumptions.

**Not positioning as:** Homeschooling-specific scheduling system, multitenant adapter for existing code, or general calendar tool.

### 2.2 Strategic Approach
- **Core Engine First:** Build a universal scheduling engine that accepts structured input data
- **Configuration-Driven:** Institutional characteristics defined through configuration, not code changes
- **Incremental Expansion:** Start with homeschooling tenant, expand to other institution types via tenant configuration
- **Feature Stratification:** Clear separation between core product, add-on features, and custom packages

---

## 3. Data Model

### 3.1 Core Entities (Generic)
All data structures are designed to be institution-agnostic:

| Entity | Description |
|--------|-------------|
| **Institution** | Legal entity/tenant with its own configuration |
| **Learning Group** | Collection of students following same learning path |
| **Subject** | Academic discipline or learning unit |
| **Instructor** | Educator/personnel delivering learning sessions |
| **Schedule Session** | Specific time-bounded learning activity |
| **Resource** | Room, equipment, or other consumable assets |
| **Time Slot** | Defined period (day, date range, recurring pattern) |

### 3.2 Configuration Over Hardcoding
Institutional characteristics are **configured per tenant**, not embedded in engine logic:

- **Academic Level:** Defined per institution (not hardcoded SD/SMP/SMA)
- **Delivery Mode:** Per-institution setting (online, onsite, hybrid)
- **Session Type:** Per-institution configuration (reguler, private, praktikum, dll)
- **Scheduling Period:** Per-institution (bulanan, mingguan, semester, custom)
- **Location Structure:** Per-institution (single cabang or multi-branch)

---

## 4. Scheduling Engine

### 4.1 Optimization Approach
**Constraint-based optimization** using Google OR-Tools CP-SAT solver.

**Input Structure (Generic):**
```json
{
  "tenant_id": "string",
  "scheduling_window": {
    "start_date": "YYYY-MM-DD",
    "end_date": "YYYY-MM-DD"
  },
  "sessions": [...],
  "instructors": [...],
  "groups": [...],
  "resources": [...],
  "constraints": [...],
  "preferences": [...]
}
```

**Solver Does NOT Know:**
- Institution type (homeschooling, school, tutoring)
- Specific academic levels
- Delivery mode preferences (unless configured)

### 4.2 Modular Constraint Architecture
Constraints are **modules that can be enabled/disabled per tenant**:

- `instructor.py` - Instructor availability, workload balance
- `group.py` - Group constraints, capacity
- `room.py` - Room assignment, capacity
- `availability.py` - Instructor/student availability
- `calendar.py` - Academic calendar, holidays
- `location.py` - Multi-branch eligibility, location preferences

### 4.3 Objective Function
Configurable per tenant. Example structure:
$$
\min \sum_{i=1}^{n} w_i P_i
$$
Where $P_i$ = penalty value for soft constraint violation, $w_i$ = priority weight.

**Hard constraints** (cannot be violated):
- Instructor only assigned to eligible locations
- Room capacity not exceeded
- No instructor assigned to two sessions at same time
- Session type matches delivery mode

**Soft constraints** (optimized toward):
- Preferred location assignments
- Workload balance across instructors
- Maintaining previous schedule patterns
- Minimizing room transitions

---

## 5. Multi-Tenant Architecture

### 5.1 Data Isolation Strategy
**Shared Database, Shared Schema, Tenant Isolation**

- Every table contains `tenant_id` column
- All queries automatically filtered by tenant context
- PostgreSQL Row-Level Security (RLS) as defense-in-depth
- Foreign keys include `tenant_id` to prevent cross-tenant references

### 5.2 Tenant Context
- Derived from authenticated user session
- Not passed as request parameter
- Validated on every API endpoint
- Audit logging of tenant context changes

### 5.3 Tenant Configuration
Per-tenant settings stored in `tenant_settings` table:

| Setting | Type | Description |
|---------|------|-------------|
| `scheduling_period` | enum | daily/weekly/monthly/semester/custom |
| `delivery_modes` | array | online, onsite, hybrid (institution-specific) |
| `session_types` | array | reguler, private, praktikum, dll |
| `multi_branch` | boolean | aktif/tidak |
| `instructor_preferences` | boolean | aktif/tidak |
| `optimization_priorities` | object | bobot untuk tiap objective function |

---

## 6. Feature Stratification

### 6.1 Core Product (included for all tenants)
- Institution management (profil, subscription)
- Academic structure (learning groups, subjects, instructors)
- Scheduling demand input (kebutuhan pembelajaran)
- Availability management (ketersediaan pengajar)
- CP-SAT optimization engine
- Schedule management (review, edit, approval)
- Calendar view
- Basic reporting/export (JSON, CSV basic)

### 6.2 Add-on Features (feature-flagged per tenant)
- Multi-branch management
- Instructor location preferences
- Advanced resource scheduling
- Student availability tracking
- Advanced optimization objectives
- Schedule analytics dashboard
- Partial rescheduling
- Advanced export templates

### 6.3 Custom Packages (negotiated/enterprise)
- Custom constraint implementations
- Custom optimization objectives
- External system integrations (SIAKAD, absensi)
- Custom dashboard/reporting
- Dedicated onboarding
- Custom SLA arrangements

**Prinsip:** Custom feature → configurable rule → feature flag → add-on → core product (if widely adopted).

---

## 7. Roadmap

### Phase 1 — Core Engine & Generic Model
- [ ] Refactor data model to generic academic structure
- [ ] Implement configurable scheduling periods
- [ ] Build modular constraint architecture
- [ ] Implement generic optimization input/output
- [ ] Create homeschooling tenant as first customer
- [ ] Validate scheduling output against existing schedules

### Phase 2 — Multi-Tenant Foundation
- [ ] Tenant management API
- [ ] Tenant isolation (database + application layer)
- [ ] Tenant configuration system
- [ ] Feature flag/entitlement system
- [ ] Subscription/billing foundation
- [ ] Audit logging implementation

### Phase 3 — SaaS Productization
- [ ] Core feature set implementation
- [ ] Add-on feature system
- [ ] Onboarding workflow
- [ ] Self-service tenant creation
- [ ] Usage monitoring & quotas
- [ ] Documentation & support workflow

### Phase 4 — Market Expansion
- [ ] Pilot with schools (K-12)
- [ ] Pilot with tutoring centers
- [ ] Pilot with course institutions
- [ ] Custom package development framework
- [ ] Integration points (SIAKAD, etc.)
- [ ] Internationalization/i18n

---

## 8. Technology Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | Next.js 14 (App Router), React, TypeScript |
| **Backend** | Next.js API Routes, Node.js, TypeScript |
| **Database** | PostgreSQL 14+ |
| **ORM** | Prisma |
| **Optimization** | Python 3.11+, OR-Tools CP-SAT |
| **Deployment** | Docker, Docker Compose, Cloud Provider (AWS/Render/Vercel) |
| **Authentication** | NextAuth.js or custom JWT |
| **Billing** | Stripe (Phase 3+) |

---

## 9. Non-Goals (Explicitly Out of Scope)

These features are intentionally NOT in the initial scope to keep focus:

- Report card/value generation (outside scheduling domain)
- Payment/billing management (separate product domain)
- LMS integration (separate category)
- National curriculum management (too specific)
- Absence tracking (can be integration)
- Advanced branch management (add-on)
- Travel-time optimization (advanced custom)
- Calendar sharing with external systems (Phase 4+)

**Focus remains:** Menghasilkan jadwal akademik yang valid, efisien, dan sesuai kebijakan institusi.

---

## 10. Success Metrics

- **Schedule Quality:** Percentage of constraints satisfied in generated schedules
- **Optimization Time:** Time to generate schedule for typical tenant size
- **Tenant Onboarding Time:** Time from signup to first valid schedule
- **Constraint Satisfaction Rate:** Hard constraints never violated, soft constraints improving over iterations
- **Multi-Tenant Isolation:** Zero data leakage between tenants in testing