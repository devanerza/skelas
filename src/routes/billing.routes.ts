import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { PLANS, getPlan, type PlanName } from "../config/plans";
import {
  createCheckoutSession,
  isStripeConfigured,
  verifyStripeSignature,
} from "../services/stripe.service";
import { logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

const SOLVER_COST_PER_SECOND_USD = Number(
  process.env.SOLVER_COST_PER_SECOND_USD || "0.002"
);

router.get("/plans", async (req, res) => {
  res.json({
    plans: Object.values(PLANS),
    stripeConfigured: isStripeConfigured(),
  });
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
    stripeConfigured: isStripeConfigured(),
  });
});

const checkoutSchema = z.object({
  plan: z.enum(["PROFESSIONAL", "ENTERPRISE"]),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

router.post(
  "/checkout-session",
  authorize(["ADMIN"]),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const input = checkoutSchema.parse(req.body);
    const plan = PLANS[input.plan];
    const baseUrl = process.env.APP_URL || "http://localhost:3000";
    const session = await createCheckoutSession({
      institutionId,
      plan: input.plan,
      priceUsd: plan.priceMonthlyUsd,
      successUrl:
        input.successUrl || `${baseUrl}/billing/success?plan=${input.plan}`,
      cancelUrl: input.cancelUrl || `${baseUrl}/billing/cancel`,
    });
    res.status(201).json(session);
  }
);

export async function billingWebhook(req: Request, res: Response) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new HttpError(
      503,
      "Stripe webhook is not configured (set STRIPE_WEBHOOK_SECRET)",
      "STRIPE_NOT_CONFIGURED"
    );
  }
  const payload = req.body as Buffer;
  const signature = req.headers["stripe-signature"] as string | undefined;
  if (!verifyStripeSignature(payload, signature, secret)) {
    throw new HttpError(400, "Invalid Stripe signature", "INVALID_SIGNATURE");
  }

  const event = JSON.parse(payload.toString("utf8"));
  if (event.type === "checkout.session.completed") {
    const session = event.data?.object || {};
    const institutionId = session.metadata?.institutionId || session.client_reference_id;
    const plan = session.metadata?.plan as PlanName | undefined;
    if (institutionId && plan && PLANS[plan]) {
      const institution = await prisma.institution.findUnique({
        where: { id: institutionId },
      });
      if (institution) {
        await prisma.institution.update({
          where: { id: institutionId },
          data: { subscriptionPlan: plan, status: "ACTIVE" },
        });
        await logAudit({
          institutionId,
          action: "SUBSCRIPTION_UPDATED",
          entityType: "Institution",
          entityId: institutionId,
          changes: { plan, stripeSessionId: session.id },
        });
      }
    }
  } else if (event.type === "customer.subscription.deleted") {
    const institutionId = event.data?.object?.metadata?.institutionId;
    if (institutionId) {
      await prisma.institution
        .update({
          where: { id: institutionId },
          data: { subscriptionPlan: "BASIC" },
        })
        .catch(() => undefined);
    }
  }
  res.json({ received: true });
}

// ---------------------------------------------------------------------------
// Monitoring: usage metrics, cost tracking
// ---------------------------------------------------------------------------

router.get("/monitoring/usage", async (req, res) => {
  const institutionId = req.institutionId!;
  const institution = await prisma.institution.findUnique({
    where: { id: institutionId },
  });
  const plan = getPlan(institution?.subscriptionPlan);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    instructors,
    locations,
    sessions,
    groups,
    runsThisMonth,
    usageAggregate,
    agentUsage,
  ] = await Promise.all([
    prisma.instructor.count({ where: { institutionId } }),
    prisma.location.count({ where: { institutionId } }),
    prisma.scheduleSession.count({ where: { institutionId } }),
    prisma.learningGroup.count({ where: { institutionId } }),
    prisma.schedulingRun.count({
      where: { institutionId, createdAt: { gte: monthStart } },
    }),
    prisma.solverUsage.aggregate({
      where: { institutionId, createdAt: { gte: monthStart } },
      _sum: { durationMs: true },
      _count: { _all: true },
    }),
    prisma.solverUsage.findMany({
      where: { institutionId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const solverMs = usageAggregate._sum.durationMs || 0;
  res.json({
    plan: plan.name,
    periodStart: monthStart.toISOString(),
    usage: {
      instructors,
      locations,
      sessions,
      groups,
      solverRunsThisMonth: runsThisMonth,
      solverExecutionsThisMonth: usageAggregate._count._all,
      solverDurationMsThisMonth: solverMs,
      estimatedSolverCostUsd:
        Math.round((solverMs / 1000) * SOLVER_COST_PER_SECOND_USD * 1e6) / 1e6,
    },
    limits: plan.limits,
    recentSolverUsage: agentUsage,
  });
});

export default router;
