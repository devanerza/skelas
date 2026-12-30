import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { requireFeature } from "../middleware/require-feature.middleware";
import { assertTenantRecord, logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

// ---------------------------------------------------------------------------
// Multi-branch & instructor location preferences
// ---------------------------------------------------------------------------

const instructorLocationsSchema = z.object({
  locationIds: z.array(z.string()),
});

router.get(
  "/instructors/:instructorId/locations",
  requireFeature("multiBranch"),
  async (req, res) => {
    const instructor = await prisma.instructor.findUnique({
      where: { id: String(req.params.instructorId) },
    });
    await assertTenantRecord(req, "Instructor", instructor);
    const links = await prisma.instructorLocation.findMany({
      where: {
        institutionId: req.institutionId!,
        instructorId: instructor!.id,
      },
      include: { location: true },
    });
    res.json(links);
  }
);

router.put(
  "/instructors/:instructorId/locations",
  authorize(["ADMIN"]),
  requireFeature("multiBranch"),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const instructor = await prisma.instructor.findUnique({
      where: { id: String(req.params.instructorId) },
    });
    await assertTenantRecord(req, "Instructor", instructor);
    const input = instructorLocationsSchema.parse(req.body);

    for (const locationId of input.locationIds) {
      const location = await prisma.location.findUnique({ where: { id: locationId } });
      await assertTenantRecord(req, "Location", location);
    }

    await prisma.$transaction(async (tx) => {
      await tx.instructorLocation.deleteMany({
        where: { institutionId, instructorId: instructor!.id },
      });
      if (input.locationIds.length > 0) {
        await tx.instructorLocation.createMany({
          data: input.locationIds.map((locationId) => ({
            institutionId,
            instructorId: instructor!.id,
            locationId,
          })),
        });
      }
    });

    await logAudit({
      institutionId,
      performedBy: req.user?.id,
      action: "UPDATE_INSTRUCTOR_LOCATIONS",
      entityType: "Instructor",
      entityId: instructor!.id,
      changes: input,
      req,
    });
    const links = await prisma.instructorLocation.findMany({
      where: { institutionId, instructorId: instructor!.id },
      include: { location: true },
    });
    res.json(links);
  }
);

const preferencesSchema = z.object({
  preferences: z.array(
    z.object({
      locationId: z.string(),
      weight: z.number().min(0).max(10),
    })
  ),
});

router.get(
  "/instructors/:instructorId/preferences",
  requireFeature("instructorPreferences"),
  async (req, res) => {
    const instructor = await prisma.instructor.findUnique({
      where: { id: String(req.params.instructorId) },
    });
    await assertTenantRecord(req, "Instructor", instructor);
    const prefs = await prisma.instructorLocationPreference.findMany({
      where: {
        institutionId: req.institutionId!,
        instructorId: instructor!.id,
      },
      include: { location: true },
    });
    res.json(prefs);
  }
);

router.put(
  "/instructors/:instructorId/preferences",
  authorize(["ADMIN"]),
  requireFeature("instructorPreferences"),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const instructor = await prisma.instructor.findUnique({
      where: { id: String(req.params.instructorId) },
    });
    await assertTenantRecord(req, "Instructor", instructor);
    const input = preferencesSchema.parse(req.body);

    for (const pref of input.preferences) {
      const location = await prisma.location.findUnique({
        where: { id: pref.locationId },
      });
      await assertTenantRecord(req, "Location", location);
    }

    await prisma.$transaction(async (tx) => {
      await tx.instructorLocationPreference.deleteMany({
        where: { institutionId, instructorId: instructor!.id },
      });
      if (input.preferences.length > 0) {
        await tx.instructorLocationPreference.createMany({
          data: input.preferences.map((p) => ({
            institutionId,
            instructorId: instructor!.id,
            locationId: p.locationId,
            weight: p.weight,
          })),
        });
      }
    });
    const prefs = await prisma.instructorLocationPreference.findMany({
      where: { institutionId, instructorId: instructor!.id },
      include: { location: true },
    });
    res.json(prefs);
  }
);

// ---------------------------------------------------------------------------
// Branch hierarchy view
// ---------------------------------------------------------------------------

router.get("/branches", requireFeature("multiBranch"), async (req, res) => {
  const locations = await prisma.location.findMany({
    where: { institutionId: req.institutionId! },
    orderBy: { name: "asc" },
  });
  res.json(locations);
});

// ---------------------------------------------------------------------------
// Analytics dashboard
// ---------------------------------------------------------------------------

router.get(
  "/analytics/overview",
  requireFeature("analyticsDashboard"),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const [sessions, schedules, runs, instructors, locations, groups] =
      await Promise.all([
        prisma.scheduleSession.findMany({
          where: { institutionId },
          select: {
            id: true,
            status: true,
            instructorId: true,
            locationId: true,
            startDate: true,
            startTime: true,
            endTime: true,
          },
        }),
        prisma.schedule.findMany({
          where: { institutionId },
          select: { status: true },
        }),
        prisma.schedulingRun.findMany({
          where: { institutionId },
          select: { status: true, durationMs: true, objectiveValue: true },
        }),
        prisma.instructor.findMany({
          where: { institutionId },
          select: { id: true, name: true },
        }),
        prisma.location.findMany({
          where: { institutionId },
          select: { id: true, name: true, type: true },
        }),
        prisma.learningGroup.count({ where: { institutionId } }),
      ]);

    const byStatus: Record<string, number> = {};
    const loadByInstructor: Record<string, number> = {};
    const usageByLocation: Record<string, number> = {};
    for (const session of sessions) {
      byStatus[session.status] = (byStatus[session.status] || 0) + 1;
      if (session.instructorId) {
        loadByInstructor[session.instructorId] =
          (loadByInstructor[session.instructorId] || 0) + 1;
      }
      if (session.locationId) {
        usageByLocation[session.locationId] =
          (usageByLocation[session.locationId] || 0) + 1;
      }
    }
    const completedRuns = runs.filter((r) => r.status === "COMPLETED");
    res.json({
      totals: {
        sessions: sessions.length,
        schedules: schedules.length,
        runs: runs.length,
        instructors: instructors.length,
        locations: locations.length,
        groups,
      },
      sessionsByStatus: byStatus,
      instructorLoad: instructors.map((i) => ({
        instructorId: i.id,
        name: i.name,
        sessions: loadByInstructor[i.id] || 0,
      })),
      locationUsage: locations.map((l) => ({
        locationId: l.id,
        name: l.name,
        type: l.type,
        sessions: usageByLocation[l.id] || 0,
      })),
      runs: {
        completed: completedRuns.length,
        failed: runs.filter((r) => r.status === "FAILED").length,
        totalDurationMs: runs.reduce((sum, r) => sum + (r.durationMs || 0), 0),
      },
    });
  }
);

// ---------------------------------------------------------------------------
// Advanced export template
// ---------------------------------------------------------------------------

function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

router.get(
  "/exports/schedules/:scheduleId",
  requireFeature("advancedExport"),
  async (req, res) => {
    const schedule = await prisma.schedule.findUnique({
      where: { id: String(req.params.scheduleId) },
      include: {
        sessions: {
          include: {
            subject: true,
            learningGroup: true,
            instructor: true,
            location: true,
          },
          orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
        },
      },
    });
    await assertTenantRecord(req, "Schedule", schedule);
    if (!schedule) throw new HttpError(404, "Schedule not found", "NOT_FOUND");
    const template = String(req.query.template || "detailed");
    const header = [
      "date",
      "day",
      "start",
      "end",
      "duration_minutes",
      "subject_code",
      "subject",
      "group",
      "instructor",
      "location",
      "room_type",
      "session_type",
      "delivery_mode",
      "status",
    ];
    const dayNames = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const rows = schedule.sessions.map((s) => {
      const dow = s.dayOfWeek ?? new Date(s.startDate).getUTCDay();
      return [
        s.startDate.toISOString().slice(0, 10),
        dayNames[dow],
        s.startTime,
        s.endTime,
        s.durationMinutes,
        s.subject?.code || "",
        s.subject?.name || s.name,
        s.learningGroup?.name || "",
        s.instructor?.name || "",
        s.location?.name || "",
        s.location?.type || "",
        s.sessionType || "",
        s.deliveryMode || "",
        template === "compact" ? "" : s.status,
      ];
    });
    const body = [header, ...rows]
      .map((row) => row.map(csvEscape).join(","))
      .join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="schedule-${schedule.id}-${template}.csv"`
    );
    res.send(body);
  }
);

export default router;
