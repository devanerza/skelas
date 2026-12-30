import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { logAudit } from "../services/audit.service";
import { HttpError } from "../utils/http-error";

const router = Router();

router.get("/status", async (req, res) => {
  const institutionId = req.institutionId!;
  const [
    institution,
    settings,
    groups,
    subjects,
    instructors,
    locations,
    demands,
    availability,
    runs,
  ] = await Promise.all([
    prisma.institution.findUnique({ where: { id: institutionId } }),
    prisma.tenantSettings.findUnique({ where: { institutionId } }),
    prisma.learningGroup.count({ where: { institutionId } }),
    prisma.subject.count({ where: { institutionId } }),
    prisma.instructor.count({ where: { institutionId } }),
    prisma.location.count({ where: { institutionId } }),
    prisma.schedulingDemand.count({ where: { institutionId } }),
    prisma.availabilitySlot.count({ where: { institutionId } }),
    prisma.schedulingRun.count({ where: { institutionId } }),
  ]);

  const steps = [
    {
      key: "tenant",
      label: "Create tenant",
      done: Boolean(institution),
    },
    {
      key: "settings",
      label: "Configure scheduling period and settings",
      done: Boolean(settings),
    },
    {
      key: "academic-structure",
      label: "Add groups and subjects",
      done: groups > 0 && subjects > 0,
    },
    {
      key: "people-and-resources",
      label: "Add instructors, locations and availability",
      done: instructors > 0 && locations > 0 && availability > 0,
    },
    {
      key: "demands",
      label: "Define scheduling demand",
      done: demands > 0,
    },
    {
      key: "first-run",
      label: "Run initial optimization",
      done: runs > 0,
    },
  ];

  res.json({
    completed: steps.every((s) => s.done),
    nextStep: steps.find((s) => !s.done)?.key || null,
    steps,
  });
});

const sampleDataSchema = z.object({
  preset: z
    .enum(["homeschooling", "school", "tutoring", "generic"])
    .default("generic"),
});

type Preset = "homeschooling" | "school" | "tutoring" | "generic";

interface SampleConfig {
  period: string;
  groups: Array<{ name: string; code: string; level: string; capacity: number }>;
  subjects: Array<{ name: string; code: string }>;
  instructors: string[];
  locations: Array<{ name: string; type: string; capacity?: number }>;
  demands: Array<{ group: string; subject: string; instructor: string; count: number; duration: number; deliveryMode: string }>;
}

const SAMPLES: Record<Preset, SampleConfig> = {
  homeschooling: {
    period: "monthly",
    groups: [{ name: "Kelas Rumah 1", code: "HR-1", level: "elementary", capacity: 5 }],
    subjects: [
      { name: "Matematika", code: "MATH" },
      { name: "Bahasa Indonesia", code: "BIN" },
    ],
    instructors: ["Pendamping 1"],
    locations: [{ name: "Rumah Belajar", type: "room", capacity: 10 }],
    demands: [
      { group: "Kelas Rumah 1", subject: "Matematika", instructor: "Pendamping 1", count: 4, duration: 60, deliveryMode: "onsite" },
      { group: "Kelas Rumah 1", subject: "Bahasa Indonesia", instructor: "Pendamping 1", count: 4, duration: 60, deliveryMode: "onsite" },
    ],
  },
  school: {
    period: "daily",
    groups: [
      { name: "Kelas 10A", code: "10A", level: "secondary", capacity: 30 },
      { name: "Kelas 10B", code: "10B", level: "secondary", capacity: 30 },
    ],
    subjects: [
      { name: "Matematika", code: "MATH" },
      { name: "Fisika", code: "PHY" },
      { name: "Sejarah", code: "HIST" },
    ],
    instructors: ["Guru Matematika", "Guru Fisika", "Guru Sejarah"],
    locations: [
      { name: "Ruang 101", type: "room", capacity: 35 },
      { name: "Lab Fisika", type: "lab", capacity: 30 },
    ],
    demands: [
      { group: "Kelas 10A", subject: "Matematika", instructor: "Guru Matematika", count: 3, duration: 90, deliveryMode: "onsite" },
      { group: "Kelas 10A", subject: "Fisika", instructor: "Guru Fisika", count: 2, duration: 90, deliveryMode: "onsite" },
      { group: "Kelas 10A", subject: "Sejarah", instructor: "Guru Sejarah", count: 2, duration: 90, deliveryMode: "onsite" },
      { group: "Kelas 10B", subject: "Matematika", instructor: "Guru Matematika", count: 3, duration: 90, deliveryMode: "onsite" },
      { group: "Kelas 10B", subject: "Fisika", instructor: "Guru Fisika", count: 2, duration: 90, deliveryMode: "onsite" },
      { group: "Kelas 10B", subject: "Sejarah", instructor: "Guru Sejarah", count: 2, duration: 90, deliveryMode: "onsite" },
    ],
  },
  tutoring: {
    period: "weekly",
    groups: [
      { name: "Batch Reguler", code: "REG", level: "mixed", capacity: 12 },
      { name: "Batch Private", code: "PRV", level: "mixed", capacity: 3 },
    ],
    subjects: [
      { name: "Matematika", code: "MATH" },
      { name: "Bahasa Inggris", code: "ENG" },
    ],
    instructors: ["Tutor A", "Tutor B"],
    locations: [
      { name: "Ruang Reguler", type: "room", capacity: 15 },
      { name: "Ruang Online", type: "online" },
    ],
    demands: [
      { group: "Batch Reguler", subject: "Matematika", instructor: "Tutor A", count: 2, duration: 90, deliveryMode: "onsite" },
      { group: "Batch Reguler", subject: "Bahasa Inggris", instructor: "Tutor B", count: 2, duration: 90, deliveryMode: "online" },
      { group: "Batch Private", subject: "Matematika", instructor: "Tutor A", count: 2, duration: 60, deliveryMode: "onsite" },
    ],
  },
  generic: {
    period: "monthly",
    groups: [{ name: "Group 1", code: "G1", level: "general", capacity: 20 }],
    subjects: [{ name: "Subject 1", code: "SUB1" }],
    instructors: ["Instructor 1"],
    locations: [{ name: "Room 1", type: "room", capacity: 25 }],
    demands: [
      { group: "Group 1", subject: "Subject 1", instructor: "Instructor 1", count: 2, duration: 60, deliveryMode: "onsite" },
    ],
  },
};

router.post(
  "/sample-data",
  authorize(["ADMIN"]),
  async (req, res) => {
    const institutionId = req.institutionId!;
    const { preset } = sampleDataSchema.parse(req.body || {});
    const existing = await prisma.learningGroup.count({ where: { institutionId } });
    if (existing > 0) {
      throw new HttpError(
        409,
        "Tenant already has academic data; sample import skipped",
        "DATA_EXISTS"
      );
    }
    const config = SAMPLES[preset];

    const created = await prisma.$transaction(async (tx) => {
      await tx.tenantSettings.update({
        where: { institutionId },
        data: { schedulingPeriod: config.period },
      });

      const groups = new Map<string, string>();
      for (const g of config.groups) {
        const row = await tx.learningGroup.create({
          data: { institutionId, ...g },
        });
        groups.set(g.name, row.id);
      }
      const subjects = new Map<string, string>();
      for (const s of config.subjects) {
        const row = await tx.subject.create({ data: { institutionId, ...s } });
        subjects.set(s.name, row.id);
      }
      const instructors = new Map<string, string>();
      for (const name of config.instructors) {
        const row = await tx.instructor.create({
          data: {
            institutionId,
            name,
            availabilitySlots: {
              create: [1, 2, 3, 4, 5].map((day) => ({
                institutionId,
                dayOfWeek: day,
                startTime: "07:00",
                endTime: "21:00",
              })),
            },
          },
        });
        instructors.set(name, row.id);
      }
      for (const l of config.locations) {
        await tx.location.create({
          data: {
            institutionId,
            name: l.name,
            type: l.type,
            capacity: l.capacity ?? null,
          },
        });
      }
      for (const d of config.demands) {
        await tx.schedulingDemand.create({
          data: {
            institutionId,
            learningGroupId: groups.get(d.group)!,
            subjectId: subjects.get(d.subject)!,
            instructorId: instructors.get(d.instructor)!,
            sessionsPerPeriod: d.count,
            durationMinutes: d.duration,
            deliveryMode: d.deliveryMode,
          },
        });
      }
      return {
        groups: config.groups.length,
        subjects: config.subjects.length,
        instructors: config.instructors.length,
        locations: config.locations.length,
        demands: config.demands.length,
      };
    });

    await logAudit({
      institutionId,
      performedBy: req.user?.id,
      action: "IMPORT_SAMPLE_DATA",
      entityType: "Institution",
      entityId: institutionId,
      changes: { preset },
      req,
    });
    res.status(201).json({ preset, created });
  }
);

export default router;
