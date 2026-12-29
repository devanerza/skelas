import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../server";
import { authenticate, authorize, validateTenantScope, handlePrismaError } from "../middleware/auth.middleware";
import { body } from "express-validator";

const router = Router();

// GET /api/institutions - Get all institutions (admin only)
router.get(
  "/",
  authenticate,
  authorize(["ADMIN"]),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const institutions = await prisma.institution.findMany({
        orderBy: { name: "asc" },
      });

      return res.json(institutions);
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/institutions/:id - Get institution by ID
router.get(
  "/:id",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;

      const institution = await prisma.institution.findUnique({
        where: { id },
        include: {
          tenantSettings: true,
          learningGroups: true,
          subjects: true,
          instructors: true,
          scheduleSessions: {
            take: 5, // Limit for overview
          },
        },
      });

      if (!institution) {
        return res.status(404).json({ error: "Institution not found" });
      }

      return res.json(institution);
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/institutions - Create new institution
router.post(
  "/",
  authenticate,
  authorize(["ADMIN"]),
  [
    body("name").notEmpty().withMessage("Name required"),
    body("slug").optional().isString(),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, slug } = req.body;

      const institution = await prisma.institution.create({
        data: {
          name,
          slug: slug || name.toLowerCase().replace(/\s+/g, "-"),
        },
      });

      return res.status(201).json(institution);
    } catch (error) {
      next(error);
    }
  }
);

// PUT /api/institutions/:id - Update institution
router.put(
  "/:id",
  authenticate,
  authorize(["ADMIN"]),
  async (req: Request, res: Response, NextFunction) => {
    try {
      const { id } = req.params;
      const { name, slug } = req.body;

      const institution = await prisma.institution.update({
        where: { id },
        data: {
          name,
          slug,
        },
      });

      return res.json(institution);
    } catch (error) {
      next(error);
    }
  }
);

// DELETE /api/institutions/:id - Delete institution
router.delete(
  "/:id",
  authenticate,
  authorize(["ADMIN"]),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;

      await prisma.institution.delete({
        where: { id },
      });

      return res.json({ message: "Institution deleted successfully" });
    } catch (error) {
      next(error);
    }
  }
);

export default router;