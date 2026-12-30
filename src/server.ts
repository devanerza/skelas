import { createServer } from "node:http";
import { createApp } from "./app";
import { prisma } from "./db";

const app = createApp();
const httpServer = createServer(app);
const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
  console.log(`Academic Scheduling Platform listening on port ${PORT}`);
});

const shutdown = async () => {
  await prisma.$disconnect().catch(() => undefined);
  httpServer.close(() => process.exit(0));
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

export { app, httpServer };
