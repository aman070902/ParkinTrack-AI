import { Router } from "express";
import { query } from "../config/db.js";
import { attachDemoUser } from "../middleware/demoUser.js";
import { buildSummary } from "../services/insightService.js";

const router = Router();

router.use(attachDemoUser);

router.get("/summary", async (req, res) => {
  const since = new Date();
  since.setDate(since.getDate() - 7);

  const [doseLogs, symptomLogs] = await Promise.all([
    query(
      `SELECT id, status, taken_at, created_at
       FROM dose_logs
       WHERE patient_id = $1 AND scheduled_date >= $2::date
       ORDER BY scheduled_date DESC, scheduled_time DESC`,
      [req.user.id, since]
    ),
    query(
      `SELECT *
       FROM symptom_logs
       WHERE patient_id = $1 AND created_at >= $2
       ORDER BY created_at DESC`,
      [req.user.id, since]
    )
  ]);

  res.json(buildSummary({ doseLogs: doseLogs.rows, symptomLogs: symptomLogs.rows }));
});

export default router;
