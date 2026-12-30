import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { getEffectiveFeatures } from "../middleware/require-feature.middleware";
import { getPlan } from "../config/plans";
import { validateConstraintModules } from "../config/constraint-modules";
import { HttpError } from "../utils/http-error";
import { logAudit } from "../services/audit.service";

const router = Router();

router.get("/", async (req, res) => {
  const institutionId = req.institutionId!;
  const [institution, tenantSettings, featureFlags, effectiveFeatures] =
    await Promise.all([
      prisma.institution.findUnique({ where: { id: institutionId } }),
      prisma.tenantSettings.findUnique({ where: { institutionId } }),
      prisma.featureFlag.findUnique({ where: { institutionId } }),
      getEffectiveFeatures(institutionId),
    ]);
  res.json({
    institution: {
      id: institution?.id,
      name: institution?.name,
      slug: institution?.slug,
      subscriptionPlan: institution?.subscriptionPlan,
      status: institution?.status,
    },
    tenantSettings,
    featureFlags,
    effectiveFeatures,
  });
});

const settingsSchema = z.object({
  schedulingPeriod: z
    .enum(["daily", "weekly", "monthly", "semester", "custom"])
    .optional(),
  schedulingWindowStart: z.coerce.date().optional().nullable(),
  schedulingWindowEnd: z.coerce.date().optional().nullable(),
  deliveryModes: z.array(z.string()).optional(),
  defaultDeliveryMode: z.string().optional(),
  sessionTypes: z.array(z.string()).optional(),
  defaultSessionType: z.string().optional(),
  multiBranch: z.boolean().optional(),
  optimizationPriorities: z.record(z.string(), z.union([z.number(), z.any()])).optional(),
  optimizerMode: z.enum(["WEIGHTED", "LEXICOGRAPHIC"]).optional(),
  enabledConstraintModules: z.array(z.string()).optional(),
  maxRoomsPerSession: z.number().int().nullable().optional(),
  maxCapacityOverride: z.number().int().nullable().optional(),
});

router.put("/settings", authorize(["ADMIN"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const input = settingsSchema.parse(req.body);

  if (input.enabledConstraintModules) {
    try {
      input.enabledConstraintModules = validateConstraintModules(
        input.enabledConstraintModules
      );
    } catch (err: any) {
      throw new HttpError(400, err.message, "INVALID_MODULE_CONFIG");
    }
  }
  if (input.multiBranch !== undefined) {
    const flags = await getEffectiveFeatures(institutionId);
    if (input.multiBranch && !flags.multiBranch) {
      throw new HttpError(
        403,
        "multiBranch feature is not entitled for this tenant",
        "FEATURE_NOT_ENTITLED"
      );
    }
  }

  const updated = await prisma.tenantSettings.update({
    where: { institutionId },
    data: input as any,
  });

  await logAudit({
    institutionId,
    performedBy: req.user?.id,
    action: "UPDATE_TENANT_SETTINGS",
    entityType: "TenantSettings",
    entityId: updated.id,
    changes: input,
    req,
  });
  res.json(updated);
});

const flagSchema = z.object({
  multiBranch: z.boolean().optional(),
  instructorPreferences: z.boolean().optional(),
  studentAvailability: z.boolean().optional(),
  advancedOptimization: z.boolean().optional(),
  analyticsDashboard: z.boolean().optional(),
  partialRescheduling: z.boolean().optional(),
  advancedExport: z.boolean().optional(),
});

router.put("/feature-flags", authorize(["ADMIN"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const input = flagSchema.parse(req.body);

  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
  });
  const plan = getPlan(institution?.subscriptionPlan);
  for (const [key, value] of Object.entries(input)) {
    if (value === true && !(plan.features as any)[key]) {
      throw new HttpError(
        403,
        `Feature '${key}' is not included in ${plan.name} plan`,
        "FEATURE_NOT_ENTITLED"
      );
    }
  }

  const flags = await prisma.featureFlag.upsert({
    where: { institutionId },
    update: input as any,
    create: { institutionId, ...(input as any) },
  });

  await logAudit({
    institutionId,
    performedBy: req.user?.id,
    action: "UPDATE_FEATURE_FLAGS",
    entityType: "FeatureFlag",
    entityId: flags.id,
    changes: input,
    req,
  });
  res.json(flags);
});

router.get("/subscription", async (req, res) => {
  const institutionId = req.institutionId!;
  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
  });
  const plan = getPlan(institution?.subscriptionPlan);
  res.json({
    subscriptionPlan: plan.name,
    status: institution?.status,
    trialEndsAt: institution?.trialEndsAt,
    plan,
  });
});

router.get("/usage", async (req, res) => {
  const institutionId = req.institutionId!;
  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
  });
  const plan = getPlan(institution?.subscriptionPlan);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [instructors, locations, sessions, solverRuns, solverUsage] =
    await Promise.all([
      prisma.instructor.count({ where: { institutionId } }),
      prisma.location.count({ where: { institutionId } }),
      prisma.scheduleSession.count({ where: { institutionId } }),
      prisma.schedulingRun.count({
        where: { institutionId, createdAt: { gte: monthStart } },
      }),
      prisma.solverUsage.aggregate({
        where: { institutionId, createdAt: { gte: monthStart } },
        _sum: { durationMs: true },
      }),
    ]);
  res.json({
    plan: plan.name,
    usage: {
      instructors,
      locations,
      sessions,
      solverRunsThisMonth: solverRuns,
      solverDurationMsThisMonth: solverUsage._sum.durationMs || 0,
    },
    limits: plan.limits,
  });
});

router.get("/audit-logs", authorize(["ADMIN"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const logs = await prisma.auditLog.findMany({
    where: { institutionId },
    orderBy: { timestamp: "desc" },
    take: 100,
  });
  res.json(logs);
});

const roleSchema = z.object({
  name: z.string().min(1),
  permissions: z.array(z.string()),
});

router.get("/roles", authorize(["ADMIN"]), async (req, res) => {
  const roles = await prisma.tenantRole.findMany({
    where: { institutionId: req.institutionId! },
  });
  res.json(roles);
});

router.put("/roles", authorize(["ADMIN"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const input = roleSchema.parse(req.body);
  const role = await prisma.tenantRole.upsert({
    where: {
      institutionId_name: { institutionId, name: input.name },
    },
    update: { permissions: input.permissions as any },
    create: {
      institutionId,
      name: input.name,
      permissions: input.permissions as any,
    },
  });
  res.json(role);
});

export default router;
