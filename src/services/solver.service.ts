import { spawn } from "node:child_process";
import path from "node:path";
import { prisma } from "../db";
import { getPlan } from "../config/plans";
import { getEffectiveFeatures } from "../middleware/require-feature.middleware";
import { HttpError } from "../utils/http-error";

const PROJECT_ROOT = path.resolve(__dirname, "../..");
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";

function minutesToTime(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function timeToMinutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

async function buildGroupAvailability(
  institutionId: string,
  groupId: string | undefined,
  featureEnabled: boolean
) {
  if (!groupId || !featureEnabled) return [];
  const students = await prisma.student.findMany({
    where: { institutionId, learningGroupId: groupId },
    include: { availabilities: true },
  });
  const studentsWithAvailability = students.filter(
    (s) => s.availabilities.length > 0
  );
  if (studentsWithAvailability.length === 0) return [];

  // Start with full-day windows Mon-Sun, intersect all student availability.
  const days = [0, 1, 2, 3, 4, 5, 6];
  let windows: Record<number, Array<[number, number]>> = {};
  for (const d of days) windows[d] = [[0, 23 * 60 + 59]];

  for (const student of studentsWithAvailability) {
    const perDay: Record<number, Array<[number, number]>> = {};
    for (const slot of student.availabilities) {
      if (!slot.isAvailable || slot.dayOfWeek == null) continue;
      perDay[slot.dayOfWeek] = perDay[slot.dayOfWeek] || [];
      perDay[slot.dayOfWeek].push([
        timeToMinutes(slot.startTime),
        timeToMinutes(slot.endTime),
      ]);
    }
    for (const d of days) {
      const allowed = perDay[d];
      if (!allowed || allowed.length === 0) {
        windows[d] = [];
        continue;
      }
      const next: Array<[number, number]> = [];
      for (const [s1, e1] of windows[d]) {
        for (const [s2, e2] of allowed) {
          const s = Math.max(s1, s2);
          const e = Math.min(e1, e2);
          if (s < e) next.push([s, e]);
        }
      }
      windows[d] = next;
    }
  }

  const slots: Array<Record<string, any>> = [];
  for (const d of days) {
    for (const [s, e] of windows[d]) {
      slots.push({
        dayOfWeek: d,
        startTime: minutesToTime(s),
        endTime: minutesToTime(e),
        isAvailable: true,
      });
    }
  }
  return slots;
}

export async function buildSolverInput(params: {
  institutionId: string;
  window?: {
    startDate?: string;
    endDate?: string;
    daysOfWeek?: number[];
    startTime?: string;
    endTime?: string;
    slotMinutes?: number;
  };
  templateId?: string;
  demands?: any[];
  holidays?: string[];
  objectiveWeights?: Record<string, number>;
  optimizerMode?: string;
  enabledModules?: string[];
  moduleConfig?: Record<string, any>;
  timeoutSeconds?: number;
  extraSessions?: any[];
}) {
  const { institutionId } = params;
  const [
    settings,
    institution,
    features,
    instructors,
    locations,
    instructorPrefs,
    instructorLocations,
    groups,
    demands,
  ] = await Promise.all([
    prisma.tenantSettings.findUnique({ where: { institutionId } }),
    prisma.institution.findUnique({ where: { id: institutionId } }),
    getEffectiveFeatures(institutionId),
    prisma.instructor.findMany({
      where: { institutionId },
      include: { availabilitySlots: true },
    }),
    prisma.location.findMany({ where: { institutionId } }),
    prisma.instructorLocationPreference.findMany({
      where: { institutionId },
    }),
    prisma.instructorLocation.findMany({ where: { institutionId } }),
    prisma.learningGroup.findMany({ where: { institutionId } }),
    params.demands
      ? Promise.resolve(params.demands)
      : prisma.schedulingDemand.findMany({ where: { institutionId } }),
  ]);

  const plan = getPlan(institution?.subscriptionPlan);
  const now = new Date();
  const defaultStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const defaultEnd = new Date(defaultStart);
  defaultEnd.setDate(defaultEnd.getDate() + 6);

  const windowSpec = {
    start_date: params.window?.startDate || defaultStart.toISOString().slice(0, 10),
    end_date: params.window?.endDate || defaultEnd.toISOString().slice(0, 10),
    days_of_week: params.window?.daysOfWeek || [1, 2, 3, 4, 5],
    start_time: params.window?.startTime || "07:00",
    end_time: params.window?.endTime || "21:00",
    slot_minutes: params.window?.slotMinutes || 30,
  };

  const locationIdSet = new Set(locations.map((l) => l.id));
  const instructorLocationMap: Record<string, string[]> = {};
  for (const link of instructorLocations) {
    if (!instructorLocationMap[link.instructorId]) {
      instructorLocationMap[link.instructorId] = [];
    }
    instructorLocationMap[link.instructorId].push(link.locationId);
  }

  const preferenceMap: Record<string, Record<string, number>> = {};
  for (const pref of instructorPrefs) {
    if (!preferenceMap[pref.instructorId]) preferenceMap[pref.instructorId] = {};
    preferenceMap[pref.instructorId][pref.locationId] = pref.weight;
  }

  // Build sessions either from template or demands.
  let sessionSpecs: any[] = [];
  if (params.templateId) {
    const template = await prisma.schedulingTemplate.findUnique({
      where: { id: params.templateId },
    });
    if (!template || template.institutionId !== institutionId) {
      throw new HttpError(404, "Template not found", "NOT_FOUND");
    }
    const pattern: any = template.pattern || {};
    const patternDays: number[] =
      pattern.days && pattern.days.length
        ? pattern.days
        : windowSpec.days_of_week;
    const entries: any[] =
      pattern.entries && pattern.entries.length
        ? pattern.entries
        : (pattern.subjects || []).map((s: any) => ({
            subjectId: typeof s === "string" ? s : s.id || s.subjectId,
            groupId: s.groupId,
            instructorId: s.instructorId,
            durationMinutes: s.durationMinutes,
            count: s.count || 1,
          }));
    const times: any[] = pattern.times || [];
    let idx = 0;
    for (const entry of entries) {
      const count = entry.count || 1;
      for (let c = 0; c < count; c++) {
        idx += 1;
        const session: any = {
          id: `tmpl-${template.id}-${idx}`,
          subject_id: entry.subjectId || null,
          group_id: entry.groupId || null,
          instructor_ids: entry.instructorId ? [entry.instructorId] : [],
          duration_minutes: entry.durationMinutes || 60,
          session_type: entry.sessionType || settings?.defaultSessionType || null,
          delivery_mode: entry.deliveryMode || settings?.defaultDeliveryMode || null,
        };
        // If template defines explicit times/days, pin candidate slots.
        const candidateTimes =
          entry.startTime && entry.endTime
            ? [{ start: entry.startTime, end: entry.endTime }]
            : times.length
              ? times.map((t: any) =>
                  typeof t === "string"
                    ? { start: t, end: null }
                    : { start: t.startTime || t.start, end: t.endTime || t.end }
                )
              : [];
        if (candidateTimes.length) {
          const candidates: any[] = [];
          const startD = new Date(windowSpec.start_date);
          const endD = new Date(windowSpec.end_date);
          const startMin = timeToMinutes(windowSpec.start_time);
          const endMin = timeToMinutes(windowSpec.end_time);
          let day = new Date(startD);
          while (day <= endD) {
            const jsDow = day.getUTCDay();
            if (patternDays.includes(jsDow)) {
              for (const t of candidateTimes) {
                let sMin = timeToMinutes(t.start);
                let eMin = t.end
                  ? timeToMinutes(t.end)
                  : sMin + session.duration_minutes;
                if (sMin >= startMin && eMin <= endMin) {
                  candidates.push({
                    date: day.toISOString().slice(0, 10),
                    start_time: minutesToTime(sMin),
                    end_time: minutesToTime(eMin),
                  });
                }
              }
            }
            day.setDate(day.getDate() + 1);
          }
          if (candidates.length) session.candidate_slots = candidates;
        }
        sessionSpecs.push(session);
      }
    }
  } else {
    let idx = 0;
    for (const demand of demands) {
      for (let c = 0; c < (demand.sessionsPerPeriod || 1); c++) {
        idx += 1;
        sessionSpecs.push({
          id: `demand-${demand.id}-${idx}`,
          demand_id: demand.id,
          subject_id: demand.subjectId,
          group_id: demand.learningGroupId,
          instructor_ids: demand.instructorId ? [demand.instructorId] : [],
          duration_minutes: demand.durationMinutes || 60,
          session_type: demand.sessionType || settings?.defaultSessionType || null,
          delivery_mode: demand.deliveryMode || settings?.defaultDeliveryMode || null,
          priority: demand.priority || 1,
        });
      }
    }
  }

  if (params.extraSessions) sessionSpecs.push(...params.extraSessions);

  const groupAvailabilityCache: Record<string, any[]> = {};
  for (const session of sessionSpecs) {
    if (session.group_id && !groupAvailabilityCache[session.group_id]) {
      groupAvailabilityCache[session.group_id] = await buildGroupAvailability(
        institutionId,
        session.group_id,
        features.studentAvailability
      );
    }
  }

  const groupSpecs: any[] = groups.map((g) => ({
    id: g.id,
    capacity: g.capacity,
    availability: groupAvailabilityCache[g.id] || [],
  }));
  for (const session of sessionSpecs) {
    if (session.group_id && !groupSpecs.find((g) => g.id === session.group_id)) {
      groupSpecs.push({
        id: session.group_id,
        availability: groupAvailabilityCache[session.group_id] || [],
      });
    }
  }

  const instructorSpecs = instructors.map((i) => ({
    id: i.id,
    name: i.name,
    availability: i.availabilitySlots.map((slot) => ({
      dayOfWeek: slot.dayOfWeek,
      date: slot.date ? slot.date.toISOString() : null,
      startTime: slot.startTime,
      endTime: slot.endTime,
      isAvailable: slot.isAvailable,
    })),
    location_ids: instructorLocationMap[i.id]
      ? instructorLocationMap[i.id].filter((id) => locationIdSet.has(id))
      : undefined,
  }));

  const resourceSpecs = locations.map((l) => ({
    id: l.id,
    name: l.name,
    type: l.type,
    capacity: l.capacity,
    branch_id: l.branchId,
  }));

  const settingsWeights =
    (settings?.optimizationPriorities as Record<string, number>) || {};
  const weights = { ...settingsWeights, ...(params.objectiveWeights || {}) };

  const enabledModules =
    params.enabledModules ||
    settings?.enabledConstraintModules ||
    ["instructor", "group", "room", "availability", "calendar", "location"];

  const requestedTimeout = Number(
    params.timeoutSeconds || plan.limits.solverTimeoutSeconds
  );
  const timeout = Math.max(
    0.5,
    Math.min(requestedTimeout, plan.limits.solverTimeoutSeconds)
  );

  const input = {
    tenant_id: institutionId,
    scheduling_window: windowSpec,
    sessions: sessionSpecs,
    instructors: instructorSpecs,
    groups: groupSpecs,
    resources: resourceSpecs,
    holidays: params.holidays || [],
    objective_weights: weights,
    optimizer_mode: (
      params.optimizerMode || settings?.optimizerMode || "WEIGHTED"
    ).toLowerCase(),
    constraints: {
      enabled_modules: enabledModules,
      module_config: {
        ...(params.moduleConfig || {}),
        location_preferences: preferenceMap,
        ...(params.templateId
          ? { source_template_id: params.templateId }
          : {}),
      },
      timeout_seconds: timeout,
    },
    preferences: {
      ...(params.optimizerMode === "LEXICOGRAPHIC" ||
      settings?.optimizerMode === "LEXICOGRAPHIC"
        ? { objective_order: Object.keys(weights) }
        : {}),
    },
  };

  return { input, settings, institution, plan, features, groups, instructors, locations };
}

export function runPythonSolver(input: any, timeoutSeconds: number): Promise<{
  result: any;
  stderr: string;
  durationMs: number;
}> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(PYTHON_BIN, ["-m", "optimization.cli"], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        PYTHONPATH: PROJECT_ROOT,
      },
    });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGKILL");
        reject(new HttpError(504, "Solver timed out", "SOLVER_TIMEOUT"));
      }
    }, (timeoutSeconds + 5) * 1000);

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new HttpError(500, `Failed to start solver: ${err.message}`, "SOLVER_START_FAILED"));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      try {
        const result = JSON.parse(stdout || "{}");
        if (code !== 0 || result.status === "ERROR") {
          reject(
            new HttpError(
              500,
              `Solver error: ${result.error || stderr || "unknown"}`,
              "SOLVER_ERROR"
            )
          );
          return;
        }
        resolve({ result, stderr, durationMs });
      } catch (err: any) {
        reject(
          new HttpError(500, `Invalid solver output: ${err.message}`, "SOLVER_OUTPUT")
        );
      }
    });

    child.stdin.write(JSON.stringify(input));
    child.stdin.end();
  });
}
