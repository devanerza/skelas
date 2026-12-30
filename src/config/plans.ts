export type PlanName = "BASIC" | "PROFESSIONAL" | "ENTERPRISE";

export interface PlanLimits {
  instructors: number;
  locations: number;
  sessions: number;
  solverRunsPerMonth: number;
  solverTimeoutSeconds: number;
}

export interface PlanFeatures {
  multiBranch: boolean;
  instructorPreferences: boolean;
  studentAvailability: boolean;
  advancedOptimization: boolean;
  analyticsDashboard: boolean;
  partialRescheduling: boolean;
  advancedExport: boolean;
}

export interface SubscriptionPlanConfig {
  name: PlanName;
  label: string;
  priceMonthlyUsd: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

export const PLANS: Record<PlanName, SubscriptionPlanConfig> = {
  BASIC: {
    name: "BASIC",
    label: "Basic",
    priceMonthlyUsd: 0,
    limits: {
      instructors: 10,
      locations: 3,
      sessions: 100,
      solverRunsPerMonth: 10,
      solverTimeoutSeconds: 5,
    },
    features: {
      multiBranch: false,
      instructorPreferences: false,
      studentAvailability: false,
      advancedOptimization: false,
      analyticsDashboard: false,
      partialRescheduling: false,
      advancedExport: false,
    },
  },
  PROFESSIONAL: {
    name: "PROFESSIONAL",
    label: "Professional",
    priceMonthlyUsd: 49,
    limits: {
      instructors: 100,
      locations: 50,
      sessions: 2000,
      solverRunsPerMonth: 200,
      solverTimeoutSeconds: 20,
    },
    features: {
      multiBranch: true,
      instructorPreferences: true,
      studentAvailability: true,
      advancedOptimization: true,
      analyticsDashboard: true,
      partialRescheduling: true,
      advancedExport: false,
    },
  },
  ENTERPRISE: {
    name: "ENTERPRISE",
    label: "Enterprise",
    priceMonthlyUsd: 299,
    limits: {
      instructors: 100000,
      locations: 100000,
      sessions: 1000000,
      solverRunsPerMonth: 100000,
      solverTimeoutSeconds: 60,
    },
    features: {
      multiBranch: true,
      instructorPreferences: true,
      studentAvailability: true,
      advancedOptimization: true,
      analyticsDashboard: true,
      partialRescheduling: true,
      advancedExport: true,
    },
  },
};

export function getPlan(plan?: string | null): SubscriptionPlanConfig {
  const key = (plan || "BASIC").toUpperCase() as PlanName;
  return PLANS[key] || PLANS.BASIC;
}
