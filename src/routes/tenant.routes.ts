import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../server";
import { authenticate, authorize, validateTenantScope, handlePrismaError } from "../middleware/auth.middleware";
import { body } from "express-validator";

const router = Router();

// GET /api/tenants - Get current tenant settings
router.get(
  "/",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      const tenantSettings = await prisma.tenantSettings.findUnique({
        where: { institutionId },
      });

      const featureFlags = await prisma.featureFlag.findUnique({
        where: { institutionId },
      });

      if (!tenantSettings) {
        return res.status(404).json({ error: "Tenant settings not found" });
      }

      return res.json({
        ...tenantSettings,
        featureFlags,
      });
    } catch (error) {
      next(error);
    }
  }
);

// PUT /api/tenants/settings - Update tenant settings
router.put(
  "/settings",
  authenticate,
  authorize(["ADMIN"]),
  [
    body("schedulingPeriod").optional()
      .isIn(["daily", "weekly", "monthly", "semester", "custom"])
      .withMessage("Invalid scheduling period"),
    body("deliveryModes").optional().isArray(),
    body("sessionTypes").optional().isArray(),
    body("multiBranch").optional().isBoolean(),
    body("optimizationPriorities").optional().isObject(),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;
      const { schedulingPeriod, deliveryModes, sessionTypes, multiBranch, optimizationPriorities } = req.body;

      const tenantSettings = await prisma.tenantSettings.update({
        where: { institutionId },
        data: {
          schedulingPeriod,
          deliveryModes,
          sessionTypes,
          multiBranch,
          optimizationPriorities: optimizationPriorities as any,
        },
      });

      return res.json(tenantSettings);
    } catch (error) {
      next(error);
    }
  }
);

// PUT /api/tenants/feature-flags - Update feature flags
router.put(
  "/feature-flags",
  authenticate,
  authorize(["ADMIN"]),
  [
    body("multiBranch").optional().isBoolean(),
    body("instructorPreferences").optional().isBoolean(),
    body("studentAvailability").optional().isBoolean(),
    body("advancedOptimization").optional().isBoolean(),
    body("analyticsDashboard").optional().isBoolean(),
    body("partialRescheduling").optional().isBoolean(),
    body("advancedExport").optional().isBoolean(),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;
      const { multiBranch, instructorPreferences, studentAvailability, advancedOptimization, analyticsDashboard, partialRescheduling, advancedExport } = req.body;

      const featureFlag = await prisma.featureFlag.upsert({
        where: { institutionId },
        update: {
          multiBranch,
          instructorPreferences,
          studentAvailability,
          advancedOptimization,
          analyticsDashboard,
          partialRescheduling,
          advancedExport,
        },
        create: {
          institutionId,
          multiBranch: multiBranch !== false,
          instructorPreferences: instructorPreferences !== false,
          studentAvailability: studentAvailability !== false,
          advancedOptimization: advancedOptimization !== false,
          analyticsDashboard: analyticsDashboard !== false,
          partialRescheduling: partialRescheduling !== false,
          advancedExport: advancedExport !== false,
        },
      });

      return res.json(featureFlag);
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/tenants/subscription - Get subscription info
router.get(
  "/subscription",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      const institution = await prisma.institution.findUnique({
        where: { institutionId },
        include: {
          tenantSettings: true,
        },
      });

      return res.json({
        subscriptionPlan: institution.subscriptionPlan,
        status: institution.status,
        tenantSettings: institution.tenantSettings,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;