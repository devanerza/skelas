import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db";
import { generateToken } from "../utils/jwt.util";
import { authenticate } from "../middleware/auth.middleware";
import { logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";
import { getPlan } from "../config/plans";

const router = Router();

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Za-z]/, "Password must include a letter")
  .regex(/[0-9]/, "Password must include a number");

const registerSchema = z.object({
  email: z.string().email(),
  password: passwordSchema,
  name: z.string().min(1).optional(),
  institutionName: z.string().min(1),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  subscriptionPlan: z
    .enum(["BASIC", "PROFESSIONAL", "ENTERPRISE"])
    .optional(),
  schedulingPeriod: z
    .enum(["daily", "weekly", "monthly", "semester", "custom"])
    .optional(),
});

router.post("/register", async (req, res) => {
  const input = registerSchema.parse(req.body);

  const existingUser = await prisma.user.findUnique({
    where: { email: input.email },
  });
  if (existingUser) {
    throw new HttpError(409, "Email already registered", "EMAIL_TAKEN");
  }

  const slugBase =
    input.slug ||
    input.institutionName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const existingSlug = await prisma.institution.findUnique({
    where: { slug: slugBase },
  });
  if (existingSlug) {
    throw new HttpError(409, "Institution slug already exists", "SLUG_TAKEN");
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  const plan = getPlan(input.subscriptionPlan);

  const created = await prisma.$transaction(async (tx) => {
    const institution = await tx.institution.create({
      data: {
        name: input.institutionName,
        slug: slugBase,
        subscriptionPlan: plan.name,
      },
    });

    await tx.tenantSettings.create({
      data: {
        institutionId: institution.id,
        schedulingPeriod: input.schedulingPeriod || "monthly",
        deliveryModes: ["online", "onsite", "hybrid"],
        sessionTypes: ["reguler", "private", "praktikum"],
      },
    });

    await tx.featureFlag.create({ data: { institutionId: institution.id } });

    await tx.tenantRole.create({
      data: {
        institutionId: institution.id,
        name: "ADMIN",
        permissions: ["*"],
      },
    });

    const user = await tx.user.create({
      data: {
        email: input.email,
        name: input.name || input.institutionName,
        passwordHash,
      },
    });

    const tenantUser = await tx.tenantUser.create({
      data: {
        userId: user.id,
        institutionId: institution.id,
        role: "ADMIN",
      },
    });

    return { institution, user, tenantUser };
  });

  const token = generateToken({
    userId: created.user.id,
    institutionId: created.institution.id,
    role: created.tenantUser.role,
  });

  await logAudit({
    institutionId: created.institution.id,
    performedBy: created.user.id,
    action: "TENANT_REGISTERED",
    entityType: "Institution",
    entityId: created.institution.id,
    req,
  });

  res.status(201).json({
    token,
    user: {
      id: created.user.id,
      email: created.user.email,
      name: created.user.name,
    },
    tenant: {
      institutionId: created.institution.id,
      institutionName: created.institution.name,
      role: created.tenantUser.role,
      subscriptionPlan: created.institution.subscriptionPlan,
    },
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/login", async (req, res) => {
  const input = loginSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: {
      tenantUsers: { include: { institution: true } },
    },
  });

  if (!user || !user.passwordHash) {
    throw new HttpError(401, "Invalid credentials", "INVALID_CREDENTIALS");
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new HttpError(401, "Invalid credentials", "INVALID_CREDENTIALS");
  }

  const tenantUser = user.tenantUsers.find(
    (tu) => tu.institution.status === "ACTIVE"
  );
  if (!tenantUser) {
    throw new HttpError(401, "User has no active tenant assignment", "NO_TENANT");
  }

  const token = generateToken({
    userId: user.id,
    institutionId: tenantUser.institutionId,
    role: tenantUser.role,
  });

  await logAudit({
    institutionId: tenantUser.institutionId,
    performedBy: user.id,
    action: "LOGIN",
    entityType: "User",
    entityId: user.id,
    req,
  });

  res.json({
    token,
    user: { id: user.id, email: user.email, name: user.name },
    tenant: {
      institutionId: tenantUser.institutionId,
      institutionName: tenantUser.institution.name,
      role: tenantUser.role,
      subscriptionPlan: tenantUser.institution.subscriptionPlan,
    },
  });
});

router.get("/me", authenticate, async (req, res) => {
  res.json({ user: req.user });
});

export default router;
