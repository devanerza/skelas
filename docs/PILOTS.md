# Pilot Validation

Automated pilot coverage lives in `tests/pilots.test.js`. Run with:

```bash
npm test
```

## Presets validated

| Tenant type | Period | Preset | Validation |
|---|---|---|---|
| Homeschooling | monthly | `homeschooling` | Generic groups/subjects/instructors/rooms scheduled across a month; configurable period stored in `TenantSettings` |
| School | daily | `school` | Multiple classes, subjects, instructors and rooms scheduled across a school week; capacity + no-double-booking constraints |
| Tutoring center | weekly | `tutoring` | Batch groups with onsite + online delivery modes scheduled across a week |

## What the pilot tests assert

- Self-service onboarding creates an isolated tenant with default settings and feature flags.
- Sample preset import is generic data only; no institution-specific logic in solver.
- Scheduling period is configurable per tenant (`monthly`, `daily`, `weekly`).
- Solver produces one assignment per requested demand session.
- Saved schedules remain tenant-scoped.

## Manual pilot feedback checklist

- Configurable period matches tenant planning cycle (daily/weekly/monthly/semester/custom).
- Templates capture recurring day/time/subject/instructor patterns.
- Constraint modules can be toggled without code changes.
- Generated schedule requires no manual conflict fixes before review.
