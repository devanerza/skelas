import "express";

declare global {
  namespace Express {
    interface AuthUser {
      id: string;
      email: string;
      name: string | null;
      institutionId: string;
      role: string;
      tenantUserId: string;
    }

    interface Request {
      user?: AuthUser;
      institutionId?: string;
      userRole?: string;
    }
  }
}

export {};
