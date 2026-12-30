import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { requireFeature } from "../middleware/require-feature.middleware";
import { assertTenantRecord } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const instructorAvailabilitySchema = z.object({
  instructorId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6).optional().nullable(),
  date: z.coerce.date().optional().nullable(),
  startTime: z.string().regex(timeRegex),
  endTime: z.string().regex(timeRegex),
  isAvailable: z.boolean().optional(),
});

router.get("/instructors", async (req, res) => {
  const institutionId = req.institutionId!;
  const instructorId =
    typeof req.query.instructorId === "string" ? req.query.instructorId : undefined;
  const instructor = await prisma.instructor.findMany({
    where: { institutionId, ...(instructorId ? { id: instructorId } : {}) },
    include: { availabilitySlots: true },
  });
  if (instructorId && instructor.length === 0) {
    throw new HttpError(404, "Instructor not found", "NOT_FOUND");
  }
  res.json(instructor);
});

router.post(
  "/instructors",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const input = instructorAvailabilitySchema.parse(req.body);
    const instructor = await prisma.instructor.findUnique({
      where: { id: input.instructorId },
    });
    await assertTenantRecord(req, "Instructor", instructor);
    if (input.dayOfWeek == null && input.date == null) {
      throw new HttpError(400, "Provide dayOfWeek or date", "VALIDATION_ERROR");
    }
    const slot = await prisma.availabilitySlot.create({
      data: {
        institutionId: req.institutionId!,
        instructorId: input.instructorId,
        dayOfWeek: input.dayOfWeek ?? null,
        date: input.date ?? null,
        startTime: input.startTime,
        endTime: input.endTime,
        isAvailable: input.isAvailable !== false,
      },
    });
    res.status(201).json(slot);
  }
);

router.delete("/instructors/:id", authorize(["ADMIN", "INSTRUCTOR"]), async (req, res) => {
  const slot = await prisma.availabilitySlot.findUnique({
    where: { id: String(req.params.id) },
    include: { instructor: true },
  });
  if (!slot || slot.institutionId !== req.institutionId) {
    throw new HttpError(404, "Availability slot not found", "NOT_FOUND");
  }
  await prisma.availabilitySlot.delete({ where: { id: String(req.params.id) } });
  res.json({ message: "Availability slot deleted" });
});

// Student availability (add-on)
const studentAvailabilitySchema = z.object({
  studentId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6).optional().nullable(),
  startTime: z.string().regex(timeRegex),
  endTime: z.string().regex(timeRegex),
  isAvailable: z.boolean().optional(),
});

router.get(
  "/students",
  requireFeature("studentAvailability"),
  async (req, res) => {
    const studentId =
      typeof req.query.studentId === "string" ? req.query.studentId : undefined;
    res.json(
      await prisma.studentAvailability.findMany({
        where: {
          institutionId: req.institutionId!,
          ...(studentId ? { studentId } : {}),
        },
      })
    );
  }
);

router.post(
  "/students",
  authorize(["ADMIN", "INSTRUCTOR"]),
  requireFeature("studentAvailability"),
  async (req, res) => {
    const input = studentAvailabilitySchema.parse(req.body);
    const student = await prisma.student.findUnique({
      where: { id: input.studentId },
    });
    await assertTenantRecord(req, "Student", student);
    const slot = await prisma.studentAvailability.create({
      data: {
        ...input,
        institutionId: req.institutionId!,
        isAvailable: input.isAvailable !== false,
      },
    });
    res.status(201).json(slot);
  }
);

router.delete(
  "/students/:id",
  authorize(["ADMIN", "INSTRUCTOR"]),
  requireFeature("studentAvailability"),
  async (req, res) => {
    const slot = await prisma.studentAvailability.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!slot || slot.institutionId !== req.institutionId) {
      throw new HttpError(404, "Student availability not found", "NOT_FOUND");
    }
    await prisma.studentAvailability.delete({ where: { id: String(req.params.id) } });
    res.json({ message: "Student availability deleted" });
  }
);

// Location busy slots derived from assigned sessions
router.get("/locations/:id", async (req, res) => {
  const location = await prisma.location.findUnique({
    where: { id: String(req.params.id) },
    include: { scheduleSessions: true },
  });
  await assertTenantRecord(req, "Location", location);
  res.json({
    locationId: location!.id,
    busySlots: location!.scheduleSessions.map((s) => ({
      sessionId: s.id,
      date: s.startDate,
      startTime: s.startTime,
      endTime: s.endTime,
    })),
  });
});

export default router;
