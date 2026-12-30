import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import {
  assertQuota,
  requireFeature,
} from "../middleware/require-feature.middleware";
import { assertTenantRecord, logAudit } from "../services/audit.service";
import {
  buildSolverInput,
  runPythonSolver,
} from "../services/solver.service";
import { HttpError } from "../utils/http-error";

const router = Router();

const windowSchema = z
  .object({
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    slotMinutes: z.number().int().positive().optional(),
  })
  .optional();

const runSchema = z.object({
  window: windowSchema,
  templateId: z.string().optional(),
  holidays: z.array(z.string()).optional(),
  objectiveWeights: z.record(z.string(), z.number()).optional(),
  optimizerMode: z.enum(["WEIGHTED", "LEXICOGRAPHIC", "weighted", "lexicographic"]).optional(),
  enabledModules: z.array(z.string()).optional(),
  moduleConfig: z.record(z.string(), z.any()).optional(),
  timeoutSeconds: z.number().positive().optional(),
  saveSchedule: z.boolean().optional(),
  scheduleName: z.string().optional(),
  scheduleStatus: z.enum(["DRAFT", "REVIEW", "APPROVED"]).optional(),
});

router.post("/run", authorize(["ADMIN", "INSTRUCTOR"]), async (req, res) => {
  const institutionId = req.institutionId!;
  const input = runSchema.parse(req.body || {});

  await assertQuota(institutionId, "solverRunsPerMonth");

  const { input: solverInput, plan, features } = await buildSolverInput({
    institutionId,
    window: input.window,
    templateId: input.templateId,
    holidays: input.holidays,
    objectiveWeights: input.objectiveWeights,
    optimizerMode: input.optimizerMode,
    enabledModules: input.enabledModules,
    moduleConfig: input.moduleConfig,
    timeoutSeconds: input.timeoutSeconds,
  });

  if (
    (input.optimizerMode || "").toLowerCase() === "lexicographic" &&
    !features.advancedOptimization
  ) {
    throw new HttpError(
      403,
      "Advanced optimization objective requires advancedOptimization add-on",
      "FEATURE_NOT_ENTITLED"
    );
  }

  if (solverInput.sessions.length === 0) {
    throw new HttpError(
      400,
      "No sessions or scheduling demands available to schedule",
      "NO_SESSIONS"
    );
  }

  // Create run record first
  const run = await prisma.schedulingRun.create({
    data: {
      institutionId,
      status: "RUNNING",
      mode: (solverInput.optimizer_mode || "weighted").toUpperCase() as any,
      input: solverInput as any,
    },
  });

  try {
    const { result, durationMs } = await runPythonSolver(
      solverInput,
      solverInput.constraints.timeout_seconds
    );

    const success =
      result.status === "OPTIMAL" || result.status === "FEASIBLE";

    const updatedRun = await prisma.schedulingRun.update({
      where: { id: run.id },
      data: {
        status: success ? "COMPLETED" : "FAILED",
        objectiveValue:
          result.objective_value === null || result.objective_value === undefined
            ? null
            : Number(result.objective_value),
        durationMs,
        output: result as any,
        error: success ? null : result.reason || result.status,
      },
    });

    await prisma.solverUsage.create({
      data: {
        institutionId,
        runId: run.id,
        durationMs,
        status: result.status,
      },
    });

    let savedSchedule = null;
    if (success && (input.saveSchedule || input.scheduleName)) {
      const currentSessions = await prisma.scheduleSession.count({
        where: { institutionId },
      });
      if (
        currentSessions + result.assignments.length >
        plan.limits.sessions
      ) {
        throw new HttpError(
          403,
          `Session quota exceeded (${plan.limits.sessions}) on ${plan.name} plan`,
          "QUOTA_EXCEEDED"
        );
      }

      savedSchedule = await prisma.$transaction(async (tx) => {
        const schedule = await tx.schedule.create({
          data: {
            institutionId,
            name: input.scheduleName || `Schedule ${new Date().toISOString()}`,
            status: input.scheduleStatus || "REVIEW",
          },
        });

        for (const assignment of result.assignments) {
          const startDate = new Date(assignment.date);
          await tx.scheduleSession.create({
            data: {
              institutionId,
              scheduleId: schedule.id,
              name: `${assignment.session_id}`,
              code: assignment.session_id,
              startDate,
              endDate: startDate,
              dayOfWeek: assignment.day_of_week,
              startTime: assignment.start_time,
              endTime: assignment.end_time,
              durationMinutes: assignment.duration_minutes,
              subjectId: assignment.subject_id || undefined,
              learningGroupId: assignment.group_id || undefined,
              instructorId: assignment.instructor_id || undefined,
              locationId: assignment.location_id || undefined,
              sessionType: assignment.session_type || undefined,
              deliveryMode: assignment.delivery_mode || undefined,
              status: input.scheduleStatus || "REVIEW",
            },
          });
        }
        await tx.schedule.update({
          where: { id: schedule.id },
          data: { status: input.scheduleStatus || "REVIEW" },
        });
        return schedule;
      });

      await prisma.featureFlag
        .update({
          where: { institutionId },
          data: {
            sessionsThisMonth: { increment: result.assignments.length },
          },
        })
        .catch(() => undefined);
    }

    await logAudit({
      institutionId,
      performedBy: req.user?.id,
      action: "SCHEDULING_RUN",
      entityType: "SchedulingRun",
      entityId: run.id,
      changes: { status: result.status },
      req,
    });

    res.json({ run: updatedRun, result, schedule: savedSchedule });
  } catch (error) {
    await prisma.schedulingRun
      .update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown error",
        },
      })
      .catch(() => undefined);
    throw error;
  }
});

router.get("/runs", async (req, res) => {
  const runs = await prisma.schedulingRun.findMany({
    where: { institutionId: req.institutionId! },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json(runs);
});

router.get("/runs/:id", async (req, res) => {
  const run = await prisma.schedulingRun.findUnique({
    where: { id: req.params.id },
  });
  await assertTenantRecord(req, "SchedulingRun", run);
  res.json(run);
});

// Partial rescheduling (add-on)
const rescheduleSchema = z.object({
  scheduleId: z.string(),
  sessionIds: z.array(z.string()).optional(),
  window: windowSchema,
  holidays: z.array(z.string()).optional(),
});

router.post(
  "/reschedule",
  authorize(["ADMIN", "INSTRUCTOR"]),
  requireFeature("partialRescheduling"),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const input = rescheduleSchema.parse(req.body);
    const schedule = await prisma.schedule.findUnique({
      where: { id: input.scheduleId },
      include: { sessions: true },
    });
    await assertTenantRecord(req, "Schedule", schedule);
    if (!schedule) throw new HttpError(404, "Schedule not found", "NOT_FOUND");

    const targetIds = new Set(input.sessionIds || schedule.sessions.map((s) => s.id));
    const extraSessions = schedule.sessions.map((s) => {
      const locked = !targetIds.has(s.id);
      const spec: any = {
        id: s.id,
        subject_id: s.subjectId || null,
        group_id: s.learningGroupId || null,
        instructor_ids: s.instructorId ? [s.instructorId] : [],
        duration_minutes: s.durationMinutes,
        session_type: s.sessionType,
        delivery_mode: s.deliveryMode,
      };
      if (locked) {
        spec.candidate_slots = [
          {
            date: s.startDate.toISOString().slice(0, 10),
            start_time: s.startTime,
            end_time: s.endTime,
          },
        ];
      }
      return spec;
    });

    await assertQuota(institutionId, "solverRunsPerMonth");
    const { input: solverInput } = await buildSolverInput({
      institutionId,
      window: input.window,
      holidays: input.holidays,
      demands: [],
      extraSessions,
    });

    const run = await prisma.schedulingRun.create({
      data: {
        institutionId,
        status: "RUNNING",
        mode: "WEIGHTED",
        input: solverInput as any,
      },
    });

    const { result, durationMs } = await runPythonSolver(
      solverInput,
      solverInput.constraints.timeout_seconds
    );
    const success = result.status === "OPTIMAL" || result.status === "FEASIBLE";

    await prisma.schedulingRun.update({
      where: { id: run.id },
      data: {
        status: success ? "COMPLETED" : "FAILED",
        durationMs,
        output: result as any,
        error: success ? null : result.reason || result.status,
      },
    });
    await prisma.solverUsage.create({
      data: {
        institutionId,
        runId: run.id,
        durationMs,
        status: result.status,
      },
    });

    if (!success) {
      res.json({ runId: run.id, status: result.status, assignments: [] });
      return;
    }

    const assignments = result.assignments as any[];
    for (const a of assignments) {
      if (!targetIds.has(a.session_id)) continue;
      await prisma.scheduleSession.update({
        where: { id: a.session_id },
        data: {
          startDate: new Date(a.date),
          endDate: new Date(a.date),
          dayOfWeek: a.day_of_week,
          startTime: a.start_time,
          endTime: a.end_time,
          instructorId: a.instructor_id || null,
          locationId: a.location_id || null,
          version: { increment: 1 },
        },
      });
    }

    const updated = await prisma.schedule.findUnique({
      where: { id: schedule.id },
      include: { sessions: true },
    });
    res.json({ runId: run.id, status: result.status, schedule: updated, assignments });
  }
);

export default router;
