import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { assertTenantRecord, logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

const sessionInclude = {
  subject: true,
  learningGroup: true,
  instructor: true,
  location: true,
} as const;

router.get("/", async (req, res) => {
  const schedules = await prisma.schedule.findMany({
    where: { institutionId: req.institutionId! },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { sessions: true } } },
  });
  res.json(schedules);
});

router.get("/:id", async (req, res) => {
  const schedule = await prisma.schedule.findUnique({
    where: { id: String(req.params.id) },
    include: {
      sessions: {
        include: sessionInclude,
        orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
      },
    },
  });
  await assertTenantRecord(req, "Schedule", schedule);
  res.json(schedule);
});

const scheduleSchema = z.object({
  name: z.string().min(1),
  notes: z.string().optional().nullable(),
});

router.post("/", authorize(["ADMIN", "INSTRUCTOR"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const input = scheduleSchema.parse(req.body);
  const schedule = await prisma.schedule.create({
    data: { ...input, institutionId, status: "DRAFT" },
  });
  await logAudit({
    institutionId,
    performedBy: req.user?.id,
    action: "CREATE",
    entityType: "Schedule",
    entityId: schedule.id,
    req,
  });
  res.status(201).json(schedule);
});

const statusTransitions: Record<string, string[]> = {
  DRAFT: ["REVIEW", "CANCELLED"],
  REVIEW: ["APPROVED", "DRAFT", "CANCELLED"],
  APPROVED: ["CANCELLED", "REVIEW"],
  CANCELLED: ["DRAFT"],
  SCHEDULED: ["REVIEW", "CANCELLED"],
  CONFIRMED: ["REVIEW", "CANCELLED"],
  RESCHEDULED: ["REVIEW", "CANCELLED"],
};

const updateSchema = scheduleSchema.partial().extend({
  status: z
    .enum([
      "DRAFT",
      "SCHEDULED",
      "CONFIRMED",
      "REVIEW",
      "APPROVED",
      "CANCELLED",
      "RESCHEDULED",
    ])
    .optional(),
});

router.put("/:id", authorize(["ADMIN", "INSTRUCTOR"]), async (req, res) => {
  const existing = await prisma.schedule.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "Schedule", existing);
  const input = updateSchema.parse(req.body);
  if (
    input.status &&
    existing &&
    input.status !== existing.status &&
    !(statusTransitions[existing.status] || []).includes(input.status)
  ) {
    throw new HttpError(
      400,
      `Invalid status transition ${existing.status} -> ${input.status}`,
      "INVALID_STATUS_TRANSITION"
    );
  }
  if (input.status === "APPROVED" && req.userRole !== "ADMIN") {
    throw new HttpError(403, "Only ADMIN can approve schedules", "FORBIDDEN");
  }
  const updated = await prisma.schedule.update({
    where: { id: String(req.params.id) },
    data: input,
  });
  await logAudit({
    institutionId: req.institutionId!,
    performedBy: req.user?.id,
    action: "UPDATE",
    entityType: "Schedule",
    entityId: updated.id,
    changes: input,
    req,
  });
  res.json(updated);
});

const sessionUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  durationMinutes: z.number().int().positive().optional(),
  instructorId: z.string().nullable().optional(),
  locationId: z.string().nullable().optional(),
  status: z
    .enum([
      "DRAFT",
      "SCHEDULED",
      "CONFIRMED",
      "REVIEW",
      "APPROVED",
      "CANCELLED",
      "RESCHEDULED",
    ])
    .optional(),
});

async function getOverlapConflict(params: {
  institutionId: string;
  sessionId: string;
  startDate: Date;
  startTime: string;
  endTime: string;
  instructorId?: string | null;
  locationId?: string | null;
  learningGroupId?: string | null;
}) {
  const others = await prisma.scheduleSession.findMany({
    where: {
      institutionId: params.institutionId,
      id: { not: params.sessionId },
      status: { not: "CANCELLED" },
      startDate: params.startDate,
      startTime: { lt: params.endTime },
      endTime: { gt: params.startTime },
      OR: [
        params.instructorId ? { instructorId: params.instructorId } : {},
        params.locationId ? { locationId: params.locationId } : {},
        params.learningGroupId
          ? { learningGroupId: params.learningGroupId }
          : {},
      ].filter((clause) => Object.keys(clause).length > 0),
    },
  });
  if (others.length > 0) {
    throw new HttpError(
      409,
      "Session conflicts with another scheduled session",
      "SESSION_CONFLICT",
      { conflictingSessionIds: others.map((s) => s.id) }
    );
  }
}

router.patch(
  "/:id/sessions/:sessionId",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const schedule = await prisma.schedule.findUnique({
      where: { id: String(req.params.id) },
    });
    await assertTenantRecord(req, "Schedule", schedule);
    const session = await prisma.scheduleSession.findUnique({
      where: { id: String(req.params.sessionId) },
    });
    await assertTenantRecord(req, "ScheduleSession", session);
    if (!session || session.scheduleId !== schedule!.id) {
      throw new HttpError(404, "Session not found in schedule", "NOT_FOUND");
    }
    const input = sessionUpdateSchema.parse(req.body);
    if (input.instructorId) {
      await assertTenantRecord(
        req,
        "Instructor",
        await prisma.instructor.findUnique({ where: { id: input.instructorId } })
      );
    }
    if (input.locationId) {
      await assertTenantRecord(
        req,
        "Location",
        await prisma.location.findUnique({ where: { id: input.locationId } })
      );
    }

    const next = {
      startDate: input.startDate || session.startDate,
      startTime: input.startTime || session.startTime,
      endTime: input.endTime || session.endTime,
      instructorId:
        input.instructorId === undefined ? session.instructorId : input.instructorId,
      locationId:
        input.locationId === undefined ? session.locationId : input.locationId,
    };
    if (input.startTime || input.endTime || input.startDate || input.instructorId || input.locationId) {
      await getOverlapConflict({
        institutionId: req.institutionId!,
        sessionId: session.id,
        ...next,
        learningGroupId: session.learningGroupId,
      });
    }

    const updated = await prisma.scheduleSession.update({
      where: { id: session.id },
      data: { ...input, version: { increment: 1 } },
      include: sessionInclude,
    });
    await logAudit({
      institutionId: req.institutionId!,
      performedBy: req.user?.id,
      action: "UPDATE_SESSION",
      entityType: "ScheduleSession",
      entityId: session.id,
      changes: input,
      req,
    });
    res.json(updated);
  }
);

router.post(
  "/:id/sessions/:sessionId/approve",
  authorize(["ADMIN"]),
  async (req, res) => {
    const session = await prisma.scheduleSession.findUnique({
      where: { id: String(req.params.sessionId) },
    });
    await assertTenantRecord(req, "ScheduleSession", session);
    if (!session || session.scheduleId !== String(req.params.id)) {
      throw new HttpError(404, "Session not found in schedule", "NOT_FOUND");
    }
    const updated = await prisma.scheduleSession.update({
      where: { id: session.id },
      data: { status: "APPROVED" },
    });
    res.json(updated);
  }
);

router.get("/:id/calendar", async (req, res) => {
  const schedule = await prisma.schedule.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "Schedule", schedule);
  const where: any = {
    institutionId: req.institutionId!,
    scheduleId: schedule!.id,
    status: { not: "CANCELLED" },
  };
  if (typeof req.query.start === "string" && typeof req.query.end === "string") {
    where.startDate = {
      gte: new Date(req.query.start),
      lte: new Date(req.query.end),
    };
  }
  const sessions = await prisma.scheduleSession.findMany({
    where,
    include: sessionInclude,
    orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
  });
  res.json(
    sessions.map((s) => ({
      id: s.id,
      title: s.subject?.name || s.name,
      start: `${s.startDate.toISOString().slice(0, 10)}T${s.startTime}`,
      end: `${s.startDate.toISOString().slice(0, 10)}T${s.endTime}`,
      dayOfWeek: s.dayOfWeek,
      status: s.status,
      sessionType: s.sessionType,
      deliveryMode: s.deliveryMode,
      group: s.learningGroup?.name,
      instructor: s.instructor?.name,
      location: s.location?.name,
    }))
  );
});

function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

router.get("/:id/export", async (req, res) => {
  const schedule = await prisma.schedule.findUnique({
    where: { id: String(req.params.id) },
    include: {
      sessions: {
        include: sessionInclude,
        orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
      },
    },
  });
  await assertTenantRecord(req, "Schedule", schedule);
  const format = String(req.query.format || "csv");
  if (format === "json") {
    res.json(schedule);
    return;
  }
  const header = [
    "session_id",
    "subject",
    "group",
    "instructor",
    "location",
    "date",
    "day_of_week",
    "start_time",
    "end_time",
    "status",
    "session_type",
    "delivery_mode",
  ];
  const rows = schedule!.sessions.map((s) => [
    s.id,
    s.subject?.name || s.name,
    s.learningGroup?.name || "",
    s.instructor?.name || "",
    s.location?.name || "",
    s.startDate.toISOString().slice(0, 10),
    s.dayOfWeek ?? "",
    s.startTime,
    s.endTime,
    s.status,
    s.sessionType || "",
    s.deliveryMode || "",
  ]);
  const body = [header, ...rows]
    .map((row) => row.map(csvEscape).join(","))
    .join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="schedule-${schedule!.id}.csv"`
  );
  res.send(body);
});

export default router;
