import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../server";
import { authenticate, authorize, validateTenantScope } from "../middleware/auth.middleware";

const router = Router();

// GET /api/availability/instructor - Get instructor availability
router.get(
  "/instructor",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      const availability = await prisma.availabilitySlot.findMany({
        where: { instructorId: req.query.instructorId },
        include: {
          instructor: {
            select: { id: true, name: true, email: true },
          },
        },
      });

      return res.json(availability);
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/availability/instructor - Set instructor availability
router.post(
  "/instructor",
  authenticate,
  authorize(["ADMIN", "INSTRUCTOR"]),
  [
    body("dayOfWeek").optional().isInt({ min: 0, max: 6 }),
    body("startTime").optional().matches(/^([01]\d|2[0-3]):([0-5]\d)$/),
    body("endTime").optional().matches(/^([01]\d|2[0-3]):([0-5]\d)$/),
    body("date").optional().isISO8601(),
    body("isAvailable").optional().isBoolean(),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;
      const { instructorId, dayOfWeek, startTime, endTime, date, isAvailable } = req.body;

      const availability = await prisma.availabilitySlot.upsert({
        where: {
          instructorId_dayOfWeek_startTime_endTime: {
            instructorId: instructorId || req.user.tenantUser.institutionId,
            dayOfWeek,
            startTime,
            endTime,
          },
        },
        create: {
          instructorId: instructorId || req.user.tenantUser.institutionId,
          dayOfWeek,
          startTime,
          endTime,
          isAvailable: isAvailable !== false,
          date,
        },
        update: {
          isAvailable: isAvailable !== false,
          ...(date && { date }),
        },
      });

      return res.json(availability);
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/availability/location - Get location availability
router.get(
  "/location",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      const locations = await prisma.location.findMany({
        where: { institutionId },
        include: {
          roomAssignments: {
            include: {
              scheduleSession: {
                select: {
                  id: true,
                  startDate: true,
                  endDate: true,
                  startTime: true,
                  endTime: true,
                },
              },
            },
          },
        },
      });

      return res.json(locations);
    } catch (error) {
      next(error);
    }
  }
);

export default router;