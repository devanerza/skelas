import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../server";
import { authenticate, authorize, validateTenantScope } from "../middleware/auth.middleware";
import { execSync } from "child_process";
import path from "path";
import os from "os";

const router = Router();

// POST /api/scheduling/run - Run CP-SAT optimization engine
router.post(
  "/run",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      // Fetch scheduling data for this tenant
      const sessions = await prisma.scheduleSession.findMany({
        where: { institutionId },
        include: {
          subject: true,
          learningGroup: true,
          instructor: true,
          location: true,
        },
        take: 100, // Limit for performance
      });

      const instructors = await prisma.instructor.findMany({
        where: { institutionId },
        include: {
          availabilitySlots: true,
        },
      });

      const locations = await prisma.location.findMany({
        where: { institutionId },
      });

      const tenantSettings = await prisma.tenantSettings.findUnique({
        where: { institutionId },
      });

      const featureFlags = await prisma.featureFlag.findUnique({
        where: { institutionId },
      });

      // Prepare data for CP-SAT solver
      const schedulingData = {
        tenantId: institutionId,
        schedulingWindow: {
          startDate: new Date().toISOString().split("T")[0],
          endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
        },
        sessions: sessions.map((s) => ({
          id: s.id,
          name: s.name,
          code: s.code,
          startDate: s.startDate.toISOString(),
          endDate: s.endDate.toISOString(),
          startTime: s.startTime,
          endTime: s.endTime,
          durationMinutes: s.durationMinutes,
          subjectId: s.subjectId,
          learningGroupId: s.learningGroupId,
          instructorId: s.instructorId,
          locationId: s.locationId,
          sessionType: s.sessionType,
          deliveryMode: s.deliveryMode,
        })),
        instructors: instructors.map((i) => ({
          id: i.id,
          name: i.name,
          nipp: i.nipp,
          email: i.email,
          availabilitySlots: i.availabilitySlots.map((a) => ({
            dayOfWeek: a.dayOfWeek,
            date: a.date?.toISOString(),
            startTime: a.startTime,
            endTime: a.endTime,
            isAvailable: a.isAvailable,
          })),
        })),
        locations: locations.map((l) => ({
          id: l.id,
          name: l.name,
          code: l.code,
          type: l.type,
          capacity: l.capacity,
        })),
        tenantSettings: {
          schedulingPeriod: tenantSettings?.schedulingPeriod || "monthly",
          deliveryModes: tenantSettings?.deliveryModes || ["online", "onsite", "hybrid"],
          sessionTypes: tenantSettings?.sessionTypes || ["reguler", "private", "praktikum"],
          defaultDeliveryMode: tenantSettings?.defaultDeliveryMode || "onsite",
          defaultSessionType: tenantSettings?.defaultSessionType || "reguler",
          multiBranch: tenantSettings?.multiBranch || false,
        },
        featureFlags: {
          multiBranch: featureFlags?.multiBranch || false,
          instructorPreferences: featureFlags?.instructorPreferences || false,
          studentAvailability: featureFlags?.studentAvailability || false,
        },
      };

      // TODO: Call CP-SAT solver Python service
      // For now, return the data structure for the solver
      return res.json({
        status: "data_fetched",
        message: "Scheduling data retrieved successfully",
        data: schedulingData,
        note: "CP-SAT solver integration pending - data structure prepared",
      });
    } catch (error) {
      next(error);
    }
  }
);

// POST /api/scheduling/templates - Create scheduling template
router.post(
  "/templates",
  authenticate,
  authorize(["ADMIN", "INSTRUCTOR"]),
  [
    body("pattern").notEmpty().withMessage("Pattern required"),
    body("days").optional().isArray(),
    body("times").optional().isArray(),
    body("subjects").optional().isArray(),
    body("instructors").optional().isArray(),
  ],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;
      const { pattern, days, times, subjects, instructors } = req.body;

      const template = await prisma.$executeRaw`
        INSERT INTO scheduling_template (institution_id, pattern, days, times, subjects, instructors, created_by)
        VALUES (
          ${institutionId}::integer,
          ${pattern}::json,
          ${days}::json,
          ${times}::json,
          ${subjects}::json,
          ${instructors}::json,
          ${req.user.tenantUser.institutionId}
        )
      `;

      return res.status(201).json({ message: "Template created successfully", template });
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/scheduling/templates - Get templates
router.get(
  "/templates",
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { institutionId } = req.user.tenantUser;

      const templates = await prisma.$queryRaw`
        SELECT id, pattern, days, times, subjects, instructors, created_at
        FROM scheduling_template
        WHERE institution_id = ${institutionId}::integer
      `;

      return res.json(templates);
    } catch (error) {
      next(error);
    }
  }
);

export default router;