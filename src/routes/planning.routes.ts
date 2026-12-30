import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { assertTenantRecord, logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

// ---------------------------------------------------------------------------
// Academic periods & scheduling windows (separated per PRD)
// ---------------------------------------------------------------------------

const periodTypeSchema = z.enum([
  "daily",
  "weekly",
  "monthly",
  "semester",
  "custom",
]);

const academicPeriodSchema = z.object({
  name: z.string().min(1),
  periodType: periodTypeSchema,
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
});

router.get("/academic-periods", async (req, res) => {
  res.json(
    await prisma.academicPeriod.findMany({
      where: { institutionId: req.institutionId! },
      orderBy: { startDate: "asc" },
    })
  );
});

router.post(
  "/academic-periods",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const input = academicPeriodSchema.parse(req.body);
    const created = await prisma.academicPeriod.create({
      data: { ...input, institutionId: req.institutionId! },
    });
    res.status(201).json(created);
  }
);

router.put("/academic-periods/:id", authorize(["ADMIN"]), async (req, res) => {
  const existing = await prisma.academicPeriod.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "AcademicPeriod", existing);
  const input = academicPeriodSchema.partial().parse(req.body);
  res.json(
    await prisma.academicPeriod.update({
      where: { id: String(req.params.id) },
      data: input,
    })
  );
});

router.delete("/academic-periods/:id", authorize(["ADMIN"]), async (req, res) => {
  const existing = await prisma.academicPeriod.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "AcademicPeriod", existing);
  await prisma.academicPeriod.delete({ where: { id: String(req.params.id) } });
  res.json({ message: "AcademicPeriod deleted" });
});

const windowSchema = z.object({
  name: z.string().min(1),
  periodType: periodTypeSchema,
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5]),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  academicPeriodId: z.string().optional().nullable(),
});

router.get("/scheduling-windows", async (req, res) => {
  res.json(
    await prisma.schedulingWindow.findMany({
      where: { institutionId: req.institutionId! },
      orderBy: { startDate: "asc" },
    })
  );
});

router.post(
  "/scheduling-windows",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const input = windowSchema.parse(req.body);
    if (input.academicPeriodId) {
      const period = await prisma.academicPeriod.findUnique({
        where: { id: input.academicPeriodId },
      });
      await assertTenantRecord(req, "AcademicPeriod", period);
    }
    const created = await prisma.schedulingWindow.create({
      data: { ...input, institutionId: req.institutionId! },
    });
    res.status(201).json(created);
  }
);

router.delete("/scheduling-windows/:id", authorize(["ADMIN"]), async (req, res) => {
  const existing = await prisma.schedulingWindow.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "SchedulingWindow", existing);
  await prisma.schedulingWindow.delete({ where: { id: String(req.params.id) } });
  res.json({ message: "SchedulingWindow deleted" });
});

// ---------------------------------------------------------------------------
// Scheduling templates
// ---------------------------------------------------------------------------

const templatePatternSchema = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).optional(),
    times: z.array(z.any()).optional(),
    subjects: z.array(z.any()).optional(),
    instructors: z.array(z.any()).optional(),
    entries: z
      .array(
        z.object({
          subjectId: z.string().optional(),
          groupId: z.string().optional(),
          instructorId: z.string().optional(),
          durationMinutes: z.number().int().positive().optional(),
          sessionType: z.string().optional(),
          deliveryMode: z.string().optional(),
          count: z.number().int().positive().optional(),
          startTime: z.string().optional(),
          endTime: z.string().optional(),
        })
      )
      .optional(),
  })
  .passthrough();

const templateSchema = z.object({
  name: z.string().min(1),
  pattern: templatePatternSchema,
});

router.get("/templates", async (req, res) => {
  res.json(
    await prisma.schedulingTemplate.findMany({
      where: { institutionId: req.institutionId! },
      orderBy: { createdAt: "desc" },
    })
  );
});

router.get("/templates/:id", async (req, res) => {
  const record = await prisma.schedulingTemplate.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "SchedulingTemplate", record);
  res.json(record);
});

router.post(
  "/templates",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const input = templateSchema.parse(req.body);
    const created = await prisma.schedulingTemplate.create({
      data: { institutionId, name: input.name, pattern: input.pattern as any },
    });
    await logAudit({
      institutionId,
      performedBy: req.user?.id,
      action: "CREATE",
      entityType: "SchedulingTemplate",
      entityId: created.id,
      req,
    });
    res.status(201).json(created);
  }
);

router.put(
  "/templates/:id",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const existing = await prisma.schedulingTemplate.findUnique({
      where: { id: String(req.params.id) },
    });
    await assertTenantRecord(req, "SchedulingTemplate", existing);
    const input = templateSchema.partial().parse(req.body);
    const updated = await prisma.schedulingTemplate.update({
      where: { id: String(req.params.id) },
      data: {
        name: input.name,
        pattern: input.pattern as any,
      },
    });
    res.json(updated);
  }
);

router.delete("/templates/:id", authorize(["ADMIN"]), async (req, res) => {
  const existing = await prisma.schedulingTemplate.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "SchedulingTemplate", existing);
  await prisma.schedulingTemplate.delete({ where: { id: String(req.params.id) } });
  res.json({ message: "SchedulingTemplate deleted" });
});

// ---------------------------------------------------------------------------
// Scheduling demand
// ---------------------------------------------------------------------------

const demandSchema = z.object({
  learningGroupId: z.string(),
  subjectId: z.string(),
  instructorId: z.string().optional().nullable(),
  sessionsPerPeriod: z.number().int().positive().default(1),
  durationMinutes: z.number().int().positive().default(60),
  sessionType: z.string().optional().nullable(),
  deliveryMode: z.string().optional().nullable(),
  priority: z.number().int().min(1).max(10).default(1),
});

router.get("/demands", async (req, res) => {
  res.json(
    await prisma.schedulingDemand.findMany({
      where: { institutionId: req.institutionId! },
      include: { subject: true, learningGroup: true, instructor: true },
      orderBy: { createdAt: "desc" },
    })
  );
});

router.post(
  "/demands",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const input = demandSchema.parse(req.body);
    const [group, subject] = await Promise.all([
      prisma.learningGroup.findUnique({ where: { id: input.learningGroupId } }),
      prisma.subject.findUnique({ where: { id: input.subjectId } }),
    ]);
    await assertTenantRecord(req, "LearningGroup", group);
    await assertTenantRecord(req, "Subject", subject);
    if (input.instructorId) {
      const instructor = await prisma.instructor.findUnique({
        where: { id: input.instructorId },
      });
      await assertTenantRecord(req, "Instructor", instructor);
    }
    const created = await prisma.schedulingDemand.create({
      data: { ...input, institutionId },
    });
    res.status(201).json(created);
  }
);

router.put("/demands/:id", authorize(["ADMIN", "INSTRUCTOR"]), async (req, res) => {
  const existing = await prisma.schedulingDemand.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "SchedulingDemand", existing);
  const input = demandSchema.partial().parse(req.body);
  const updated = await prisma.schedulingDemand.update({
    where: { id: String(req.params.id) },
    data: input as any,
  });
  res.json(updated);
});

router.delete("/demands/:id", authorize(["ADMIN"]), async (req, res) => {
  const existing = await prisma.schedulingDemand.findUnique({
    where: { id: String(req.params.id) },
  });
  await assertTenantRecord(req, "SchedulingDemand", existing);
  await prisma.schedulingDemand.delete({ where: { id: String(req.params.id) } });
  res.json({ message: "SchedulingDemand deleted" });
});

export default router;
