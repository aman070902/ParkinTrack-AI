import { Router } from "express";
import { z } from "zod";
import { query } from "../config/db.js";
import { attachDemoUser } from "../middleware/demoUser.js";

const router = Router();

const symptomSchema = z.object({
  symptomType: z.enum([
    "tremor",
    "rigidity",
    "bradykinesia",
    "dyskinesia",
    "freezing",
    "fatigue",
    "mood",
    "sleep",
    "nausea",
    "dizziness",
    "other"
  ]),
  severity: z.coerce.number().min(0).max(5),
  motorState: z.enum(["on", "wearing_off", "off", "dyskinesia"]),
  notes: z.string().optional().default(""),
  loggedAt: z.coerce.date().optional()
});

function symptomScoreColumn(symptomType) {
  const columns = {
    tremor: "tremor_score",
    rigidity: "stiffness_score",
    bradykinesia: "movement_score",
    dyskinesia: "movement_score",
    freezing: "movement_score",
    fatigue: "movement_score",
    mood: "sleep_score",
    sleep: "sleep_score",
    dizziness: "balance_score",
    nausea: "balance_score",
    other: "movement_score"
  };
  return columns[symptomType] || "movement_score";
}

function symptomTypeFromRow(row) {
  const scores = [
    ["tremor", row.tremor_score],
    ["rigidity", row.stiffness_score],
    ["bradykinesia", row.movement_score],
    ["dizziness", row.balance_score],
    ["sleep", row.sleep_score]
  ].filter(([, value]) => value !== null && value !== undefined);

  return scores[0]?.[0] || "other";
}

function severityFromRow(row) {
  const values = [
    row.tremor_score,
    row.stiffness_score,
    row.movement_score,
    row.balance_score,
    row.sleep_score
  ]
    .filter((value) => value !== null && value !== undefined)
    .map(Number);

  return values.length ? Math.max(...values) : 0;
}

function motorStateFromSeverity(severity) {
  if (severity >= 4) {
    return "off";
  }

  if (severity >= 3) {
    return "wearing_off";
  }

  return "on";
}

function symptomLogResponse(row) {
  const severity = severityFromRow(row);

  return {
    id: row.id,
    _id: String(row.id),
    patient_id: row.patient_id,
    symptomType: symptomTypeFromRow(row),
    severity,
    motorState: motorStateFromSeverity(severity),
    notes: row.notes || "",
    loggedAt: row.created_at,
    created_at: row.created_at,
    tremor_score: row.tremor_score,
    stiffness_score: row.stiffness_score,
    movement_score: row.movement_score,
    balance_score: row.balance_score,
    sleep_score: row.sleep_score,
    medication_taken: row.medication_taken,
    medication_time: row.medication_time,
    webcam_score: row.webcam_score,
    risk_score: row.risk_score
  };
}

router.get("/:patientId", async (req, res) => {
  const result = await query(
    "SELECT * FROM symptom_logs WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 100",
    [req.params.patientId]
  );
  res.json(result.rows.map(symptomLogResponse));
});

router.use(attachDemoUser);

router.get("/", async (req, res) => {
  const result = await query(
    "SELECT * FROM symptom_logs WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 100",
    [req.user.id]
  );
  res.json(result.rows.map(symptomLogResponse));
});

router.post("/", async (req, res) => {
  const payload = symptomSchema.parse(req.body);
  const column = symptomScoreColumn(payload.symptomType);
  const result = await query(
    `INSERT INTO symptom_logs (patient_id, ${column}, notes, created_at)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [req.user.id, payload.severity, payload.notes, payload.loggedAt || new Date()]
  );
  res.status(201).json(symptomLogResponse(result.rows[0]));
});

export default router;
