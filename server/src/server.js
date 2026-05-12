import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import authRoutes from "./routes/authRoutes.js";
import doseRoutes from "./routes/doseRoutes.js";
import insightRoutes from "./routes/insightRoutes.js";
import medicationRoutes from "./routes/medicationRoutes.js";
import movementTestRoutes from "./routes/movementTestRoutes.js";
import predictionRoutes from "./routes/predictionRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import symptomRoutes from "./routes/symptomRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import { errorHandler, notFound } from "./middleware/errorMiddleware.js";

const allowedOrigins = [
  process.env.CLIENT_ORIGIN,
  "http://localhost:5173",
  "http://127.0.0.1:5173"
].filter(Boolean);

export function createServer() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins
    })
  );
  app.use(express.json());
  app.use(morgan("dev"));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "parkintrack-api" });
  });

  app.use("/api/users", userRoutes);
  app.use("/api/auth", authRoutes);
  console.log("[startup] Auth routes mounted at /api/auth");
  app.use("/api/medications", medicationRoutes);
  console.log("[startup] Medication routes mounted at /api/medications");
  app.use("/api/doses", doseRoutes);
  console.log("[startup] Dose routes mounted at /api/doses");
  app.use("/api/symptoms", symptomRoutes);
  console.log("[startup] Symptom routes mounted at /api/symptoms");
  app.use("/api/movement-tests", movementTestRoutes);
  console.log("[startup] Movement test routes mounted at /api/movement-tests");
  app.use("/api/predictions", predictionRoutes);
  console.log("[startup] Prediction routes mounted at /api/predictions");
  app.use("/api/insights", insightRoutes);
  console.log("[startup] Insight routes mounted at /api/insights");
  app.use("/api/reports", reportRoutes);
  console.log("[startup] Report routes mounted at /api/reports");

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
