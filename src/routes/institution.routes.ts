import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { authorize } from "../middleware/auth.middleware";
import { logAudit } from "../services/audit.service";

const router = Router();

// Current tenant institution (never list other tenants)
router.get("/", async (req, res) => {
  const institution = await prisma.institution.findUnique({
    where: { id: req.institutionId! },
    include: {
      tenantSettings: true,
      featureFlags: true,
    },
  });
  res.json(institution);
});

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
});

router.put("/", authorize(["ADMIN"]), async (req, res) => {
  const input = updateSchema.parse(req.body);
  const institution = await prisma.institution.update({
    where: { id: req.institutionId! },
    data: input,
  });
  await logAudit({
    institutionId: req.institutionId!,
    performedBy: req.user?.id,
    action: "UPDATE_INSTITUTION",
    entityType: "Institution",
    entityId: institution.id,
    changes: input,
    req,
  });
  res.json(institution);
});

export default router;
