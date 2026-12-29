/**
 * Authentication and authorization middleware for multi-tenant isolation
 * 
 * Critical rules (from CHECKLIST.md):
 * - All queries must include institutionId filter - never omit it
 * - Tenant context comes from authenticated User's TenantUser relationship
 * - Never assume institutionId from request body/params - always from auth
 */

import { Request, Response, NextFunction } from "express";
import { PrismaClientKnownRequestError } from "@prisma/client";

/**
 * Extract institutionId from the authenticated user's TenantUser relationship
 * 
 * Expected req.user format:
 * {
 *   id: string,
 *   email: string,
 *   tenantUser: {
 *     institutionId: string,
 *     role: "ADMIN" | "INSTRUCTOR" | "TEACHER" | "VIEWER"
 *   }
 * }
 */
export const authenticate = (req: Request, res: Response, next: NextFunction) => {
  try {
    // Extract tenant context from auth token/user session
    const user = (req as any).user;

    if (!user || !user.tenantUser) {
      return res.status(401).json({
        error: "Authentication required - no tenant context found",
      });
    }

    const { institutionId, role } = user.tenantUser;

    // Store institutionId on the request for all downstream handlers
    req.institutionId = institutionId;
    req.userRole = role;

    // Validate that institution exists
    // (will be checked more thoroughly in route handlers)

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Optional: Role-based access control per tenant
 * 
 * @param allowedRoles - Array of roles that can access this endpoint
 */
export const authorize = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(401).json({ error: "Authentication required" });
    }

    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        error: "Forbidden - insufficient permissions",
      });
    }

    next();
  };
};

/**
 * Validate that institutionId is present in the request
 * This is a safety check - all queries must be tenant-scoped
 */
export const validateTenantScope = (req: Request, res: Response, next: NextFunction) => {
  if (req.institutionId) {
    next();
    return;
  }

  return res.status(400).json({
    error: "Missing institutionId - tenant context not established",
  });
};

/**
 * Error handler for Prisma request errors related to tenant isolation
 */
export const handlePrismaError = (err: any, req: Request, res: Response, next: NextFunction) => {
  if (err.code === "P2034") {
    // Prisma P2034: Relation 'Table' does not have a configured policy
    return res.status(403).json({
      error: "Access denied - tenant isolation policy not configured",
    });
  }

  if (err.code?.startsWith("P2003")) {
    // Foreign key violation - cross-tenant reference attempt
    return res.status(403).json({
      error: "Cannot reference records from another tenant",
    });
  }

  if (err.code?.startsWith("P2002")) {
    // Unique constraint violation
    return res.status(409).json({
      error: "Duplicate entry - record already exists in this tenant",
    });
  }

  next(err);
};