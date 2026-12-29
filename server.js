/**
 * Academic Scheduling Platform - Express Server
 * Multi-tenant SaaS scheduling platform
 */

import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import { createServer } from "http";
import { PrismaClient } from "@prisma/client";

import authRoutes from "./src/routes/auth.routes";
import institutionRoutes from "./src/routes/institution.routes";
import tenantRoutes from "./src/routes/tenant.routes";
import schedulingRoutes from "./src/routes/scheduling.routes";
import availabilityRoutes from "./src/routes/availability.routes";

// Import tenant middleware
import { authenticate, authorize } from "./src/middleware/auth.middleware";

const app = express();
const prisma = new PrismaClient();

// Middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || "http://localhost:3000",
  credentials: true,
}));
app.use(express.json({ limit: "10mb" }));
app.use(morgan("combined"));

// Health check endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// API routes (all tenant-scoped)
app.use("/api/auth", authRoutes);
app.use("/api/institutions", authenticate, institutionRoutes);
app.use("/api/tenants", authenticate, tenantRoutes);
app.use("/api/scheduling", authenticate, schedulingRoutes);
app.use("/api/availability", authenticate, availabilityRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("Error:", err);
  res.status(500).json({ error: "Internal server error" });
});

const httpServer = createServer(app);

const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
  console.log(`🚀 Academic Scheduling Platform running on port ${PORT}`);
  console.log(`📍 Environment: ${process.env.NODE_ENV || "development"}`);
});

// Graceful shutdown
process.on("SIGTERM", async () => {
  console.log("📡 SIGTERM received. Shutting down gracefully...");
  await prisma.$disconnect();
  httpServer.close(() => {
    process.exit(0);
  });
});

process.on("SIGINT", async () => {
  console.log("📡 SIGINT received. Shutting down gracefully...");
  await prisma.$disconnect();
  httpServer.close(() => {
    process.exit(0);
  });
});

export { app, prisma };