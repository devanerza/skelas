import type { Request } from "express";
import { prisma } from "../db";

export async function logAudit(params: {
  institutionId?: string | null;
  performedBy?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  changes?: unknown;
  req?: Request;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        institutionId: params.institutionId ?? undefined,
        performedBy: params.performedBy ?? undefined,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        changes: params.changes as any,
        ipAddress: params.req?.ip,
        userAgent: params.req?.headers["user-agent"],
      },
    });
  } catch (error) {
    console.error("Audit log failed:", error);
  }
}

/**
 * Verify that a record found by id belongs to the tenant. Logs a cross-tenant
 * access attempt and throws 404 when it does not.
 */
export async function assertTenantRecord(
  req: Request,
  entityType: string,
  record: { id: string; institutionId?: string | null } | null
): Promise<void> {
  const institutionId = req.institutionId;
  if (!record) {
    const { HttpError } = await import("../utils/http-error");
    throw new HttpError(404, `${entityType} not found`, "NOT_FOUND");
  }
  if (institutionId && record.institutionId && record.institutionId !== institutionId) {
    await logAudit({
      institutionId,
      performedBy: req.user?.id,
      action: "CROSS_TENANT_ACCESS_ATTEMPT",
      entityType,
      entityId: record.id,
      req,
    });
    const { HttpError } = await import("../utils/http-error");
    throw new HttpError(404, `${entityType} not found`, "NOT_FOUND");
  }
}
