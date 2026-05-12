import { Router } from "express";
import { z } from "zod";
import { query } from "../config/db.js";
import { attachDemoUser } from "../middleware/demoUser.js";

const router = Router();

const doseSchema = z.object({
  medication: z.string().min(1),
  scheduledFor: z.coerce.date(),
  takenAt: z.coerce.date().optional(),
  status: z.enum(["taken", "delayed", "skipped", "missed"]),
  notes: z.string().optional().default("")
});

const markTakenSchema = z.object({
  patient_id: z.coerce.number().int().positive(),
  medication_id: z.coerce.number().int().positive(),
  scheduled_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

function todayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function scheduledDateTime(dateString, timeString) {
  return new Date(`${dateString}T${timeString}:00`);
}

function computeStatus({ scheduledAt, takenAt }) {
  if (takenAt) {
    return "taken";
  }

  const now = new Date();
  const minutesAfterSchedule = (now.getTime() - scheduledAt.getTime()) / 60000;

  if (minutesAfterSchedule < 0) {
    return "upcoming";
  }

  if (minutesAfterSchedule <= 15) {
    return "due_now";
  }

  if (minutesAfterSchedule <= 60) {
    return "delayed";
  }

  return "missed";
}

function doseResponse({ medication, scheduleSlot, scheduledDate, doseLog }) {
  const scheduledAt = scheduledDateTime(scheduledDate, scheduleSlot.time);
  const takenAt = doseLog?.taken_at || null;
  const status = computeStatus({ scheduledAt, takenAt });

  return {
    id: `${medication.id}-${scheduledDate}-${scheduleSlot.time}`,
    medication_id: medication.id,
    medication_name: medication.name,
    dosage: medication.dosage,
    scheduled_time: scheduleSlot.time,
    scheduled_datetime: scheduledAt.toISOString(),
    scheduled_date: scheduledDate,
    status,
    taken_at: takenAt,
    instructions: medication.instructions || ""
  };
}

router.use(attachDemoUser);

router.get("/today/:patientId", async (req, res) => {
  const patientId = Number(req.params.patientId);

  if (req.authenticatedPatient && req.user.id !== patientId) {
    return res.status(403).json({ message: "Cannot view doses for another patient" });
  }

  const scheduledDate = todayDateString();
  const [medicationsResult, doseLogsResult] = await Promise.all([
    query(
      `SELECT id, name, dosage, instructions, schedule_times
       FROM medications
       WHERE patient_id = $1 AND active = true
       ORDER BY name ASC`,
      [patientId]
    ),
    query(
      `SELECT *
       FROM dose_logs
       WHERE patient_id = $1 AND scheduled_date = $2`,
      [patientId, scheduledDate]
    )
  ]);
  const doseLogsByKey = new Map(
    doseLogsResult.rows.map((log) => [`${log.medication_id}-${log.scheduled_time}`, log])
  );
  const doses = medicationsResult.rows.flatMap((medication) =>
    (medication.schedule_times || []).map((slot) =>
      doseResponse({
        medication,
        scheduleSlot: slot,
        scheduledDate,
        doseLog: doseLogsByKey.get(`${medication.id}-${slot.time}`)
      })
    )
  );

  doses.sort((a, b) => a.scheduled_datetime.localeCompare(b.scheduled_datetime));
  res.json({ doses });
});

router.post("/mark-taken", async (req, res) => {
  const payload = markTakenSchema.parse(req.body);

  if (req.authenticatedPatient && req.user.id !== payload.patient_id) {
    return res.status(403).json({ message: "Cannot mark doses for another patient" });
  }

  const medicationResult = await query(
    `SELECT id
     FROM medications
     WHERE id = $1 AND patient_id = $2 AND active = true`,
    [payload.medication_id, payload.patient_id]
  );

  if (!medicationResult.rows[0]) {
    return res.status(404).json({ message: "Medication not found" });
  }

  const result = await query(
    `INSERT INTO dose_logs (patient_id, medication_id, scheduled_date, scheduled_time, status, taken_at)
     VALUES ($1, $2, $3, $4, 'taken', CURRENT_TIMESTAMP)
     ON CONFLICT (patient_id, medication_id, scheduled_date, scheduled_time)
     DO UPDATE SET status = 'taken', taken_at = CURRENT_TIMESTAMP
     RETURNING *`,
    [payload.patient_id, payload.medication_id, payload.scheduled_date, payload.scheduled_time]
  );

  res.json({ dose: result.rows[0] });
});

router.get("/", async (req, res) => {
  const result = await query(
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
     WHERE dose_logs.patient_id = $1
     ORDER BY dose_logs.scheduled_date DESC, dose_logs.scheduled_time DESC
     LIMIT 100`,
    [req.user.id]
  );

  res.json(
    result.rows.map((row) => ({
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
      notes: "",
      created_at: row.created_at
    }))
  );
});

router.post("/", async (req, res) => {
  const payload = doseSchema.parse(req.body);
  const result = await query(
    `INSERT INTO symptom_logs (patient_id, medication_taken, medication_time, notes, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [req.user.id, ["taken", "delayed"].includes(payload.status), payload.takenAt || payload.scheduledFor, payload.notes, payload.scheduledFor]
  );
  res.status(201).json({
    id: result.rows[0].id,
    _id: String(result.rows[0].id),
    ...payload,
    medication_taken: ["taken", "delayed"].includes(payload.status),
    medication_time: payload.takenAt || payload.scheduledFor
  });
});

export default router;
