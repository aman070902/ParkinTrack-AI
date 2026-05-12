import { Router } from "express";
import { z } from "zod";
import { query } from "../config/db.js";
import { attachDemoUser } from "../middleware/demoUser.js";

const router = Router();

const movementTestSchema = z.object({
  score: z.coerce.number().min(0).max(100),
  tremorLevel: z.enum(["Low", "Moderate", "High"]),
  confidence: z.enum(["Low", "Medium", "High"]).optional().default("Medium"),
  qualityFlags: z.array(z.string()).optional().default([]),
  durationSeconds: z.coerce.number().min(1),
  timestamp: z.coerce.date().optional(),
  notes: z.string().optional().default("")
});

router.use(attachDemoUser);

router.get("/", async (req, res) => {
  const result = await query(
    `SELECT id, webcam_score, notes, created_at
     FROM symptom_logs
     WHERE patient_id = $1 AND webcam_score IS NOT NULL
     ORDER BY created_at DESC
     LIMIT 50`,
    [req.user.id]
  );
  res.json(
    result.rows.map((row) => ({
      id: row.id,
      _id: String(row.id),
      score: Number(row.webcam_score),
      tremorLevel: Number(row.webcam_score) >= 75 ? "High" : Number(row.webcam_score) >= 45 ? "Moderate" : "Low",
      confidence: "Medium",
      qualityFlags: [],
      durationSeconds: 30,
      timestamp: row.created_at,
      notes: row.notes || ""
    }))
  );
});

router.post("/", async (req, res) => {
  const payload = movementTestSchema.parse(req.body);
  const result = await query(
    `INSERT INTO symptom_logs (patient_id, webcam_score, notes, created_at)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [req.user.id, payload.score, payload.notes, payload.timestamp || new Date()]
  );
  res.status(201).json({
    id: result.rows[0].id,
    _id: String(result.rows[0].id),
    ...payload,
    timestamp: result.rows[0].created_at
  });
});

export default router;
