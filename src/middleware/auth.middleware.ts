import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db";
import { verifyToken, extractTokenFromHeader } from "../utils/jwt.util";

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const token = extractTokenFromHeader(req.headers.authorization);
    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const payload = verifyToken(token);
    if (!payload) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    const tenantUser = await prisma.tenantUser.findUnique({
      where: {
        userId_institutionId: {
          userId: payload.userId,
          institutionId: payload.institutionId,
        },
      },
      include: { user: true, institution: true },
    });

    if (!tenantUser || tenantUser.institution.status !== "ACTIVE") {
      return res.status(401).json({ error: "Tenant access revoked" });
    }

    req.user = {
      id: tenantUser.userId,
      email: tenantUser.user.email,
      name: tenantUser.user.name,
      institutionId: tenantUser.institutionId,
      role: tenantUser.role,
      tenantUserId: tenantUser.id,
    };
    req.institutionId = tenantUser.institutionId;
    req.userRole = tenantUser.role;

    return next();
  } catch (error) {
    return next(error);
  }
};

export const authorize = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.userRole) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({ error: "Forbidden - insufficient permissions" });
    }
    return next();
  };
};

export const validateTenantScope = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (req.institutionId) return next();
  return res.status(401).json({ error: "Missing tenant context" });
};
