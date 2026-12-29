import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../server";
import { generateToken, verifyToken } from "../utils/jwt.util";
import { body } from "express-validator";

const router = Router();

// POST /api/auth/login - Login and get tenant context
router.post(
  "/login",
  [
    body("email").isEmail().withMessage("Valid email required"),
    body("password").notEmpty().withMessage("Password required"),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;

      // Find user by email
      const user = await prisma.user.findUnique({
        where: { email },
        include: {
          tenantUsers: {
            include: {
              institution: true,
            },
          },
        },
      });

      if (!user) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      // Verify password (simple check for now - in production use bcrypt)
      // For demo: accept any password for the same email
      const isValidPassword = password === "password123"; // TODO: use bcrypt

      if (!isValidPassword) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      // Get the first tenant user relationship
      const tenantUser = user.tenantUsers[0];

      if (!tenantUser) {
        return res.status(401).json({ error: "User has no tenant assignment" });
      }

      // Generate JWT with tenant context
      const token = generateToken({
        userId: user.id,
        institutionId: tenantUser.institutionId,
        role: tenantUser.role,
      });

      return res.json({
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
        },
        tenant: {
          institutionId: tenantUser.institutionId,
          institutionName: tenantUser.institution.name,
          role: tenantUser.role,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/auth/register - Create new tenant and user
router.post(
  "/register",
  [
    body("email").isEmail().withMessage("Valid email required"),
    body("password").notEmpty().withMessage("Password required"),
    body("institutionName").notEmpty().withMessage("Institution name required"),
    body("role").isIn(["ADMIN", "INSTRUCTOR", "TEACHER", "VIEWER"]),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, institutionName, role } = req.body;

      // Check if user already exists
      const existingUser = await prisma.user.findUnique({
        where: { email },
      });

      if (existingUser) {
        return res.status(409).json({ error: "User already exists" });
      }

      // Start a transaction to create user, institution, and tenant relationship
      const result = await prisma.$transaction(async (tx) => {
        // 1. Create the institution
        const institution = await tx.institution.create({
          data: {
            name: institutionName,
            slug: institutionName.toLowerCase().replace(/\s+/g, "-"),
          },
        });

        // 2. Create the user
        const user = await tx.user.create({
          data: {
            email,
            name: institutionName,
          },
        });

        // 3. Create the tenant user relationship
        const tenantUser = await tx.tenantUser.create({
          data: {
            userId: user.id,
            institutionId: institution.id,
            role,
          },
        });

        return { user, tenantUser, institution };
      });

      // Generate token for the new user
      const token = generateToken({
        userId: result.user.id,
        institutionId: result.tenantUser.institutionId,
        role: result.tenantUser.role,
      });

      return res.status(201).json({
        token,
        user: {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
        },
        tenant: {
          institutionId: result.tenantUser.institutionId,
          institutionName: result.institution.name,
          role: result.tenantUser.role,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;