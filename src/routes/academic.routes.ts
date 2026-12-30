import { Router, Request } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { assertQuota } from "../middleware/require-feature.middleware";
import { assertTenantRecord, logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

interface CrudConfig {
  path: string;
  model: string;
  entity: string;
  createSchema: z.ZodTypeAny;
  updateSchema: z.ZodTypeAny;
  quotaKind?: "instructors" | "locations";
  foreignKeys?: Record<string, string>; // field -> model name
}

async function verifyForeignKeys(
  req: Request,
  value: Record<string, any>,
  foreignKeys: Record<string, string> = {}
) {
  for (const [field, model] of Object.entries(foreignKeys)) {
    const id = value[field];
    if (!id) continue;
    const record = await (prisma as any)[model].findUnique({ where: { id } });
    await assertTenantRecord(req, model, record);
  }
}

function registerCrud(config: CrudConfig) {
  const delegate = () => (prisma as any)[config.model];

  router.get(`/${config.path}`, async (req, res) => {
    const institutionId = req.institutionId!;
    const where: any = { institutionId };
    if (typeof req.query.q === "string" && req.query.q) {
      where.name = { contains: req.query.q, mode: "insensitive" };
    }
    const items = await delegate().findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(items);
  });

  router.get(`/${config.path}/:id`, async (req, res) => {
    const record = await delegate().findUnique({ where: { id: String(req.params.id) } });
    await assertTenantRecord(req, config.entity, record);
    res.json(record);
  });

  router.post(
    `/${config.path}`,
    authorize(["ADMIN", "INSTRUCTOR"]),
    async (req, res) => {
      const institutionId = req.institutionId!;
      const input = config.createSchema.parse(req.body);
      if (config.quotaKind) await assertQuota(institutionId, config.quotaKind);
      await verifyForeignKeys(req, input, config.foreignKeys);

      const record = await delegate().create({
        data: { ...(input as any), institutionId },
      });
      await logAudit({
        institutionId,
        performedBy: req.user?.id,
        action: "CREATE",
        entityType: config.entity,
        entityId: record.id,
        changes: input,
        req,
      });
      res.status(201).json(record);
    }
  );

  router.put(
    `/${config.path}/:id`,
    authorize(["ADMIN", "INSTRUCTOR"]),
    async (req, res) => {
      const institutionId = req.institutionId!;
      const existing = await delegate().findUnique({
        where: { id: String(req.params.id) },
      });
      await assertTenantRecord(req, config.entity, existing);
      const input = config.updateSchema.parse(req.body);
      await verifyForeignKeys(req, input, config.foreignKeys);
      const record = await delegate().update({
        where: { id: String(req.params.id) },
        data: input,
      });
      await logAudit({
        institutionId,
        performedBy: req.user?.id,
        action: "UPDATE",
        entityType: config.entity,
        entityId: record.id,
        changes: input,
        req,
      });
      res.json(record);
    }
  );

  router.delete(
    `/${config.path}/:id`,
    authorize(["ADMIN"]),
    async (req, res) => {
      const institutionId = req.institutionId!;
      const existing = await delegate().findUnique({
        where: { id: String(req.params.id) },
      });
      await assertTenantRecord(req, config.entity, existing);
      await delegate().delete({ where: { id: String(req.params.id) } });
      await logAudit({
        institutionId,
        performedBy: req.user?.id,
        action: "DELETE",
        entityType: config.entity,
        entityId: String(req.params.id),
        req,
      });
      res.json({ message: `${config.entity} deleted` });
    }
  );
}

const groupSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional().nullable(),
  level: z.string().optional().nullable(),
  capacity: z.number().int().positive().optional().nullable(),
});
const groupUpdate = z.object({
  name: z.string().min(1).optional(),
  code: z.string().optional().nullable(),
  level: z.string().optional().nullable(),
  capacity: z.number().int().positive().optional().nullable(),
});

registerCrud({
  path: "groups",
  model: "learningGroup",
  entity: "LearningGroup",
  createSchema: groupSchema,
  updateSchema: groupUpdate,
});

const subjectSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});
const subjectUpdate = z.object({
  name: z.string().min(1).optional(),
  code: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});
registerCrud({
  path: "subjects",
  model: "subject",
  entity: "Subject",
  createSchema: subjectSchema,
  updateSchema: subjectUpdate,
});

const instructorSchema = z.object({
  name: z.string().min(1),
  nipp: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  photo: z.string().optional().nullable(),
});
const instructorUpdate = z.object({
  name: z.string().min(1).optional(),
  nipp: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  photo: z.string().optional().nullable(),
});
registerCrud({
  path: "instructors",
  model: "instructor",
  entity: "Instructor",
  createSchema: instructorSchema,
  updateSchema: instructorUpdate,
  quotaKind: "instructors",
});

const locationSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional().nullable(),
  type: z.string().min(1),
  capacity: z.number().int().positive().optional().nullable(),
  branchId: z.string().optional().nullable(),
});
const locationUpdate = z.object({
  name: z.string().min(1).optional(),
  code: z.string().optional().nullable(),
  type: z.string().optional(),
  capacity: z.number().int().positive().optional().nullable(),
  branchId: z.string().optional().nullable(),
});
registerCrud({
  path: "locations",
  model: "location",
  entity: "Location",
  createSchema: locationSchema,
  updateSchema: locationUpdate,
  quotaKind: "locations",
  foreignKeys: { branchId: "location" },
});

const studentSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  learningGroupId: z.string().optional().nullable(),
});
const studentUpdate = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  learningGroupId: z.string().optional().nullable(),
});
registerCrud({
  path: "students",
  model: "student",
  entity: "Student",
  createSchema: studentSchema,
  updateSchema: studentUpdate,
  foreignKeys: { learningGroupId: "learningGroup" },
});

// Learning units link subject + group
const learningUnitSchema = z.object({
  subjectId: z.string(),
  learningGroupId: z.string(),
  semester: z.string().optional().nullable(),
  credits: z.number().int().optional().nullable(),
});
router.post(
  "/learning-units",
  authorize(["ADMIN", "INSTRUCTOR"]),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const input = learningUnitSchema.parse(req.body);
    const [subject, group] = await Promise.all([
      prisma.subject.findUnique({ where: { id: input.subjectId } }),
      prisma.learningGroup.findUnique({ where: { id: input.learningGroupId } }),
    ]);
    await assertTenantRecord(req, "Subject", subject);
    await assertTenantRecord(req, "LearningGroup", group);
    const unit = await prisma.learningUnit.create({
      data: { ...(input as any), institutionId },
    });
    res.status(201).json(unit);
  }
);

router.get("/learning-units", async (req, res) => {
  const units = await prisma.learningUnit.findMany({
    where: { institutionId: req.institutionId! },
    include: { subject: true, learningGroup: true },
  });
  res.json(units);
});

export default router;
