import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db";
import { getPlan, PlanFeatures } from "../config/plans";
import { HttpError } from "../utils/http-error";

export type FeatureKey = keyof PlanFeatures;

const FEATURE_FLAG_FIELD: Record<FeatureKey, string> = {
  multiBranch: "multiBranch",
  instructorPreferences: "instructorPreferences",
  studentAvailability: "studentAvailability",
  advancedOptimization: "advancedOptimization",
  analyticsDashboard: "analyticsDashboard",
  partialRescheduling: "partialRescheduling",
  advancedExport: "advancedExport",
};

export async function getEffectiveFeatures(
  institutionId: string
): Promise<Record<FeatureKey, boolean>> {
  const [institution, flags] = await Promise.all([
    prisma.institution.findUnique({ where: { id: institutionId } }),
    prisma.featureFlag.findUnique({ where: { institutionId } }),
  ]);
  const plan = getPlan(institution?.subscriptionPlan);
  const result = {} as Record<FeatureKey, boolean>;
  for (const key of Object.keys(FEATURE_FLAG_FIELD) as FeatureKey[]) {
    const allowedByPlan = Boolean(plan.features[key]);
    const enabledByTenant = flags
      ? Boolean((flags as any)[FEATURE_FLAG_FIELD[key]])
      : false;
    result[key] = allowedByPlan && enabledByTenant;
  }
  return result;
}

export async function isFeatureEnabled(
  institutionId: string,
  feature: FeatureKey
): Promise<boolean> {
  const features = await getEffectiveFeatures(institutionId);
  return features[feature];
}

export function requireFeature(feature: FeatureKey) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const institutionId = req.institutionId;
      if (!institutionId) {
        return res.status(401).json({ error: "Missing tenant context" });
      }
      const enabled = await isFeatureEnabled(institutionId, feature);
      if (!enabled) {
        return next(
          new HttpError(
            403,
            `Feature '${feature}' is not enabled for this tenant`,
            "FEATURE_NOT_ENTITLED"
          )
        );
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export async function assertQuota(
  institutionId: string,
  kind: "instructors" | "locations" | "sessions" | "solverRunsPerMonth"
): Promise<void> {
  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
  });
  const plan = getPlan(institution?.subscriptionPlan);
  const limit = plan.limits[kind];

  if (kind === "instructors") {
    const count = await prisma.instructor.count({ where: { institutionId } });
    if (count >= limit) {
      throw new HttpError(
        403,
        `Instructor quota exceeded (${limit}) on ${plan.name} plan`,
        "QUOTA_EXCEEDED"
      );
    }
  } else if (kind === "locations") {
    const count = await prisma.location.count({ where: { institutionId } });
    if (count >= limit) {
      throw new HttpError(
        403,
        `Location quota exceeded (${limit}) on ${plan.name} plan`,
        "QUOTA_EXCEEDED"
      );
    }
  } else if (kind === "sessions") {
    const count = await prisma.scheduleSession.count({ where: { institutionId } });
    if (count >= limit) {
      throw new HttpError(
        403,
        `Session quota exceeded (${limit}) on ${plan.name} plan`,
        "QUOTA_EXCEEDED"
      );
    }
  } else if (kind === "solverRunsPerMonth") {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const count = await prisma.schedulingRun.count({
      where: { institutionId, createdAt: { gte: monthStart } },
    });
    if (count >= limit) {
      throw new HttpError(
        403,
        `Monthly solver run quota exceeded (${limit}) on ${plan.name} plan`,
        "QUOTA_EXCEEDED"
      );
    }
  }
}
