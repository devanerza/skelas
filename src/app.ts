import express from "express";
import path from "node:path";
import helmet from "helmet";
import cors from "cors";

import authRoutes from "./routes/auth.routes";
import institutionRoutes from "./routes/institution.routes";
import tenantRoutes from "./routes/tenant.routes";
import academicRoutes from "./routes/academic.routes";
import planningRoutes from "./routes/planning.routes";
import schedulingRoutes from "./routes/scheduling.routes";
import availabilityRoutes from "./routes/availability.routes";
import scheduleRoutes from "./routes/schedules.routes";
import addonRoutes from "./routes/addons.routes";
import onboardingRoutes from "./routes/onboarding.routes";
import billingRoutes, { billingWebhook } from "./routes/billing.routes";

import { authenticate } from "./middleware/auth.middleware";
import { errorHandler } from "./middleware/error.middleware";

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "script-src": ["'self'", "'unsafe-inline'"],
          "style-src": ["'self'", "'unsafe-inline'"],
        },
      },
    })
  );
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || "http://localhost:3000",
      credentials: true,
    })
  );
  app.post("/api/billing/webhook", express.raw({ type: "application/json" }), billingWebhook);
  app.use(express.json({ limit: "10mb" }));

  app.use(express.static(path.join(__dirname, "..", "public")));

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/institutions", authenticate, institutionRoutes);
  app.use("/api/tenants", authenticate, tenantRoutes);
  app.use("/api/academic", authenticate, academicRoutes);
  app.use("/api/planning", authenticate, planningRoutes);
  app.use("/api/scheduling", authenticate, schedulingRoutes);
  app.use("/api/availability", authenticate, availabilityRoutes);
  app.use("/api/schedules", authenticate, scheduleRoutes);
  app.use("/api/addons", authenticate, addonRoutes);
  app.use("/api/onboarding", authenticate, onboardingRoutes);
  app.use("/api/billing", authenticate, billingRoutes);

  app.use((req, res) => {
    res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
  });

  app.use(errorHandler);

  return app;
}
