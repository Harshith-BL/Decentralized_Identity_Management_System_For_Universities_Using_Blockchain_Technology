import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { corsOrigins } from "./config";
import { errorHandler, notFound } from "./middleware/error";
import { adminRouter } from "./routes/admin";
import { publicRouter } from "./routes/public";
import { verifierRouter } from "./routes/verifier";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: corsOrigins, methods: ["GET", "POST"], allowedHeaders: ["Content-Type", "Authorization", "X-Poll-Token"] }));
  app.use(express.json({ limit: "100kb" }));
  app.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));

  app.use("/api", publicRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/verifier", verifierRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
