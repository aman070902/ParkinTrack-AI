import { Router } from "express";
import { query } from "../config/db.js";
import { patientResponse } from "../db/patientQueries.js";
import { attachDemoUser } from "../middleware/demoUser.js";
import { buildSummary } from "../services/insightService.js";

const router = Router();

router.use(attachDemoUser);

router.get("/weekly", async (req, res) => {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  const endDate = new Date();

  const [doseLogs, symptomLogs, movementTests] = await Promise.all([
    query(
      `SELECT
        dose_logs.id,
        dose_logs.medication_id,
        TO_CHAR(dose_logs.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
        dose_logs.scheduled_time,
        dose_logs.status,
        dose_logs.taken_at,
        dose_logs.created_at,
        medications.name AS medication_name,
        medications.dosage
       FROM dose_logs
       JOIN medications ON medications.id = dose_logs.medication_id
       WHERE dose_logs.patient_id = $1 AND dose_logs.scheduled_date BETWEEN $2::date AND $3::date
       ORDER BY dose_logs.scheduled_date DESC, dose_logs.scheduled_time DESC`,
      [req.user.id, startDate, endDate]
    ),
    query(
      `SELECT *
       FROM symptom_logs
       WHERE patient_id = $1 AND created_at BETWEEN $2 AND $3
       ORDER BY created_at DESC`,
      [req.user.id, startDate, endDate]
    ),
    query(
      `SELECT id, webcam_score, notes, created_at
       FROM symptom_logs
       WHERE patient_id = $1 AND webcam_score IS NOT NULL AND created_at BETWEEN $2 AND $3
       ORDER BY created_at DESC`,
      [req.user.id, startDate, endDate]
    )
  ]);

  const medicationRows = await query(
    `SELECT id, name, dosage, active
     FROM medications
     WHERE patient_id = $1 AND active = true
     ORDER BY name ASC`,
    [req.user.id]
  );
  const medications = (req.user.medications || []).map((name, index) => ({
    id: `baseline-${index + 1}`,
    name,
    active: true
  })).concat(medicationRows.rows);
  const doseRows = doseLogs.rows.map((row) => ({
    id: row.id,
    _id: String(row.id),
    medication: {
      id: row.medication_id,
      name: row.medication_name,
      dosage: row.dosage
    },
    scheduledFor: `${row.scheduled_date}T${row.scheduled_time}:00`,
    takenAt: row.taken_at,
    status: row.status,
    created_at: row.created_at
  }));
  const movementRows = movementTests.rows.map((row) => ({
    id: row.id,
    score: Number(row.webcam_score),
    timestamp: row.created_at,
    notes: row.notes || ""
  }));

  res.json({
    user: patientResponse(req.user),
    startDate,
    endDate,
    medications,
    doseLogs: doseRows,
    symptomLogs: symptomLogs.rows,
    movementTests: movementRows,
    latestMovementTest: movementRows[0] || null,
    insight: buildSummary({ doseLogs: doseRows, symptomLogs: symptomLogs.rows })
  });
});

export default router;
