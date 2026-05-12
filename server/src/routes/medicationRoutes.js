import { Router } from "express";
import { z } from "zod";
import { attachDemoUser } from "../middleware/demoUser.js";
import { query } from "../config/db.js";

const router = Router();

function normalizeSchedule(value) {
  if (typeof value === "string") {
    return value
      .split(",")
      .map((time) => time.trim())
      .filter(Boolean)
      .map((time) => ({ time, label: "" }));
  }

  if (Array.isArray(value)) {
    return value
      .map((slot) => (typeof slot === "string" ? { time: slot, label: "" } : slot))
      .filter((slot) => slot?.time);
  }

  return [];
}

const medicationSchema = z.object({
  name: z.string().min(1),
  dosage: z.string().min(1),
  instructions: z.string().optional().default(""),
  schedule: z.preprocess(
    normalizeSchedule,
    z.array(
      z.object({
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        label: z.string().optional().default("")
      })
    )
  ).optional().default([]),
  schedule_times: z.preprocess(
    normalizeSchedule,
    z.array(
      z.object({
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        label: z.string().optional().default("")
      })
    )
  ).optional().default([]),
  active: z.boolean().optional()
}).transform((payload) => ({
  ...payload,
  schedule: payload.schedule.length > 0 ? payload.schedule : payload.schedule_times
}));

router.use(attachDemoUser);

router.get("/", async (req, res) => {
  const baselineMedications = (req.user.medications || []).map((name, index) => ({
    id: `baseline-${index + 1}`,
    _id: `baseline-${index + 1}`,
    name,
    dosage: "Baseline medication",
    instructions: "Recorded during patient registration.",
    schedule: [],
    active: true
  }));
  const result = await query(
    `SELECT id, name, dosage, instructions, schedule_times, active, created_at
     FROM medications
     WHERE patient_id = $1
     ORDER BY active DESC, name ASC`,
    [req.user.id]
  );
  const scheduledMedications = result.rows.map((medication) => ({
    id: medication.id,
    _id: String(medication.id),
    name: medication.name,
    dosage: medication.dosage,
    instructions: medication.instructions || "",
    schedule: medication.schedule_times || [],
    active: medication.active,
    created_at: medication.created_at
  }));

  res.json([...baselineMedications, ...scheduledMedications]);
});

router.post("/", async (req, res) => {
  const payload = medicationSchema.parse(req.body);
  const result = await query(
    `INSERT INTO medications (patient_id, name, dosage, instructions, schedule_times, active)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     RETURNING *`,
    [
      req.user.id,
      payload.name,
      payload.dosage,
      payload.instructions,
      JSON.stringify(payload.schedule),
      payload.active ?? true
    ]
  );
  const saved = result.rows[0];
  const medication = {
    id: saved.id,
    _id: String(saved.id),
    name: saved.name,
    dosage: saved.dosage,
    instructions: saved.instructions || "",
    schedule: saved.schedule_times || [],
    active: saved.active,
    created_at: saved.created_at
  };
  res.status(201).json(medication);
});

router.patch("/:id", async (req, res) => {
  const payload = medicationSchema.partial().parse(req.body);
  const updates = {
    name: payload.name,
    dosage: payload.dosage,
    instructions: payload.instructions,
    schedule_times: payload.schedule ? JSON.stringify(payload.schedule) : undefined,
    active: payload.active
  };
  const result = await query(
    `UPDATE medications
     SET
      name = COALESCE($1, name),
      dosage = COALESCE($2, dosage),
      instructions = COALESCE($3, instructions),
      schedule_times = COALESCE($4::jsonb, schedule_times),
      active = COALESCE($5, active)
     WHERE id = $6 AND patient_id = $7
     RETURNING *`,
    [
      updates.name,
      updates.dosage,
      updates.instructions,
      updates.schedule_times,
      updates.active,
      req.params.id,
      req.user.id
    ]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ message: "Medication not found" });
  }

  const medication = result.rows[0];
  res.json({
    id: medication.id,
    _id: String(medication.id),
    name: medication.name,
    dosage: medication.dosage,
    instructions: medication.instructions || "",
    schedule: medication.schedule_times || [],
    active: medication.active
  });
});

router.delete("/:id", async (req, res) => {
  const result = await query(
    `UPDATE medications
     SET active = false
     WHERE id = $1 AND patient_id = $2
     RETURNING id, active`,
    [req.params.id, req.user.id]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ message: "Medication not found" });
  }

  res.json({ id: result.rows[0].id, _id: String(result.rows[0].id), active: result.rows[0].active });
});

export default router;
