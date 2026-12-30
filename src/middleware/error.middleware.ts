import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { HttpError } from "../utils/http-error";

export const errorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (res.headersSent) return next(err);

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      code: "VALIDATION_ERROR",
      details: err.issues,
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      details: err.details,
    });
  }

  if (err?.code === "P2002") {
    return res.status(409).json({
      error: "Duplicate entry for this tenant",
      code: "UNIQUE_VIOLATION",
    });
  }
  if (err?.code === "P2025") {
    return res.status(404).json({ error: "Record not found", code: "NOT_FOUND" });
  }
  if (err?.code === "P2003") {
    return res.status(400).json({
      error: "Invalid reference or cross-tenant reference",
      code: "FOREIGN_KEY_VIOLATION",
    });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({ error: "Internal server error" });
};
