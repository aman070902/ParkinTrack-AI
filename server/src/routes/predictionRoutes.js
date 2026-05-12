import { Router } from "express";
import { z } from "zod";
import { pool, query } from "../config/db.js";
import { mockPredictionAgent } from "../services/mockPredictionAgent.js";
import { runOpenAIPredictionAgent } from "../services/openaiPredictionAgent.js";
import { summarizePatientContextForLLM } from "../services/predictionContextSummary.js";

const router = Router();

const outcomeSchema = z.object({
  prediction_id: z.coerce.number().int().positive(),
  patient_id: z.coerce.number().int().positive(),
  happened: z.boolean(),
  actual_severity: z.coerce.number().optional(),
  notes: z.string().optional().default("")
});

const alertIdSchema = z.coerce.number().int().positive();

const symptomCheckSchema = z.object({
  patient_id: z.coerce.number().int().positive(),
  symptom: z.enum(["tremor", "stiffness", "slow movement", "balance", "sleep"]),
  severity: z.coerce.number().min(0).max(10),
  motor_state: z.enum(["on", "wearing_off", "off"]).optional().default("on"),
  notes: z.string().optional().default("")
});

function symptomToScoreColumn(symptom) {
  const columns = {
    tremor: "tremor_score",
    stiffness: "stiffness_score",
    "slow movement": "movement_score",
    balance: "balance_score",
    sleep: "sleep_score"
  };

  return columns[symptom];
}

function predictionSelect() {
  return `SELECT
    id,
    patient_id,
    risk_percentage,
    risk_level,
    expected_severity,
    confidence,
    hours_until_window,
    prediction_window_start,
    prediction_window_end,
    reason,
    explanation,
    recommended_actions,
    source,
    status,
    created_at
  FROM risk_predictions`;
}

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

function computeDoseStatus({ scheduledAt, takenAt }) {
  if (takenAt) {
    return "taken";
  }

  const minutesAfterSchedule = (Date.now() - scheduledAt.getTime()) / 60000;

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

async function getPatientContext(patientId) {
  const patientResult = await query(
    `SELECT id, name, age, severity_stage, diagnosis_year, medications, main_symptoms
     FROM patients
     WHERE id = $1`,
    [patientId]
  );
  const patient = patientResult.rows[0];

  if (!patient) {
    return null;
  }

  const today = todayDateString();
  const [
    medicationsResult,
    doseLogsResult,
    symptomLogsResult,
    movementTestsResult,
    outcomesResult,
    doseStats30dResult,
    historicalRiskResult
  ] = await Promise.all([
    query(
      `SELECT id, name, dosage, schedule_times, instructions
       FROM medications
       WHERE patient_id = $1 AND active = true
       ORDER BY created_at DESC
       LIMIT 20`,
      [patientId]
    ),
    query(
      `SELECT medication_id, scheduled_time, status, taken_at
       FROM dose_logs
       WHERE patient_id = $1 AND scheduled_date = $2`,
      [patientId, today]
    ),
    query(
      `SELECT tremor_score, stiffness_score, movement_score, balance_score, sleep_score, webcam_score, notes, created_at
       FROM symptom_logs
       WHERE patient_id = $1
       ORDER BY created_at DESC
       LIMIT 2000`,
      [patientId]
    ),
    query(
      `SELECT webcam_score AS score, tremor_score, movement_score, created_at
       FROM symptom_logs
       WHERE patient_id = $1 AND webcam_score IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 50`,
      [patientId]
    ),
    query(
      `SELECT happened, actual_severity, notes, confirmed_at
       FROM prediction_outcomes
       WHERE patient_id = $1
       ORDER BY created_at DESC
       LIMIT 5`,
      [patientId]
    ),
    query(
      `SELECT status, COUNT(*)::int AS count
       FROM dose_logs
       WHERE patient_id = $1
         AND scheduled_date >= (CURRENT_DATE - INTERVAL '30 days')
       GROUP BY status`,
      [patientId]
    ),
    query(
      `SELECT risk_percentage, risk_level, prediction_window_start, prediction_window_end, reason, created_at, source, status
       FROM risk_predictions
       WHERE patient_id = $1
         AND (source = 'synthetic_csv' OR status = 'historical')
       ORDER BY created_at DESC
       LIMIT 200`,
      [patientId]
    )
  ]);
  const doseLogByKey = new Map(
    doseLogsResult.rows.map((dose) => [`${dose.medication_id}-${dose.scheduled_time}`, dose])
  );
  const doseStatuses = medicationsResult.rows.flatMap((medication) =>
    (medication.schedule_times || []).map((slot) => {
      const doseLog = doseLogByKey.get(`${medication.id}-${slot.time}`);
      return {
        medication_id: medication.id,
        medication_name: medication.name,
        scheduled_time: slot.time,
        status: doseLog?.status || computeDoseStatus({
          scheduledAt: scheduledDateTime(today, slot.time),
          takenAt: doseLog?.taken_at
        }),
        taken_at: doseLog?.taken_at || null
      };
    })
  );

  const doseStats30d = {
    taken: 0,
    delayed: 0,
    missed: 0,
    skipped: 0,
    upcoming: 0,
    due_now: 0,
    other: 0,
    total: 0
  };

  for (const row of doseStats30dResult.rows) {
    const status = row.status;
    const count = Number(row.count) || 0;
    if (Object.prototype.hasOwnProperty.call(doseStats30d, status)) {
      doseStats30d[status] += count;
    } else {
      doseStats30d.other += count;
    }
    doseStats30d.total += count;
  }

  return {
    patient,
    medications: medicationsResult.rows,
    doseStatuses,
    symptomLogs: symptomLogsResult.rows,
    symptomHistory: symptomLogsResult.rows,
    movementTests: movementTestsResult.rows,
    previousOutcomes: outcomesResult.rows,
    doseStats30d,
    historicalRiskPredictions: historicalRiskResult.rows
  };
}

function medicationContextFor(alertTime, medications) {
  const alertMinutes = alertTime.getHours() * 60 + alertTime.getMinutes();
  const nearbyDoses = medications.flatMap((medication) =>
    (medication.schedule_times || [])
      .filter((slot) => {
        const [hours, minutes] = slot.time.split(":").map(Number);
        const doseMinutes = hours * 60 + minutes;
        return Math.abs(doseMinutes - alertMinutes) <= 30;
      })
      .map((slot) => `${medication.name} ${medication.dosage} scheduled at ${slot.time}`)
  );

  if (nearbyDoses.length > 0) {
    return nearbyDoses.join("; ");
  }

  return medications.length > 0
    ? "Follow today's scheduled medication plan."
    : "No medication dose due at this alert checkpoint.";
}

function buildAlerts({ prediction, medications }) {
  const alerts = [];
  const now = new Date();
  const windowStart = new Date(prediction.prediction_window_start);
  const windowEnd = new Date(prediction.prediction_window_end);
  let alertTime = new Date(now.getTime() + 30 * 60 * 1000);

  while (alertTime <= windowStart) {
    const minutesUntilWindow = Math.max(0, Math.round((windowStart.getTime() - alertTime.getTime()) / 60000));
    alerts.push({
      alert_time: alertTime.toISOString(),
      minutes_until_window: minutesUntilWindow,
      message: `Possible Parkinson worsening episode predicted between ${windowStart.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
      })} and ${windowEnd.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
      })}. Risk: ${prediction.risk_percentage}%. ${minutesUntilWindow} minutes remaining. Complete a symptom check and follow your medication schedule.`,
      medication_context: medicationContextFor(alertTime, medications)
    });
    alertTime = new Date(alertTime.getTime() + 30 * 60 * 1000);
  }

  if (alerts.length === 0 || alerts[alerts.length - 1].minutes_until_window !== 0) {
    alerts.push({
      alert_time: windowStart.toISOString(),
      minutes_until_window: 0,
      message: `Possible Parkinson worsening episode predicted between ${windowStart.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
      })} and ${windowEnd.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
      })}. Risk: ${prediction.risk_percentage}%. 0 minutes remaining. Complete a symptom check and follow your medication schedule.`,
      medication_context: medicationContextFor(windowStart, medications)
    });
  }

  return alerts;
}

router.get("/latest/:patientId", async (req, res) => {
  const result = await query(
    `${predictionSelect()}
    WHERE patient_id = $1
    ORDER BY created_at DESC
    LIMIT 1`,
    [req.params.patientId]
  );

  if (!result.rows[0]) {
    return res.json({
      prediction: null,
      message: "No prediction available yet"
    });
  }

  res.json({ prediction: result.rows[0] });
});

router.post("/generate/:patientId", async (req, res) => {
  const patientId = Number(req.params.patientId);

  if (!Number.isInteger(patientId) || patientId <= 0) {
    return res.status(400).json({ message: "Valid patient id is required" });
  }

  try {
    const context = await getPatientContext(patientId);

    if (!context) {
      return res.status(404).json({ message: "Patient not found" });
    }

    const agentSummary = summarizePatientContextForLLM(context);
    const contextWithSummary = { ...context, agentSummary };

    let prediction;
    let predictionSource = "mock_agent";

    if (process.env.OPENAI_API_KEY?.trim()) {
      try {
        console.log("[predictions] Using OpenAI Prediction Agent");
        prediction = await runOpenAIPredictionAgent(contextWithSummary, agentSummary);
        predictionSource = "openai_agent";
      } catch (openaiError) {
        console.error("[predictions] OpenAI failed, using mock fallback");
        console.error(`[predictions] ${openaiError.message}`);
        prediction = mockPredictionAgent(contextWithSummary);
        predictionSource = "mock_agent_fallback";
      }
    } else {
      console.log("[predictions] OPENAI_API_KEY missing, using mock agent");
      prediction = mockPredictionAgent(contextWithSummary);
      predictionSource = "mock_agent";
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE risk_predictions SET status = 'replaced' WHERE patient_id = $1 AND status = 'active'",
        [patientId]
      );
      const predictionResult = await client.query(
        `INSERT INTO risk_predictions (
          patient_id,
          risk_percentage,
          risk_level,
          expected_severity,
          confidence,
          hours_until_window,
          prediction_window_start,
          prediction_window_end,
          reason,
          explanation,
          recommended_actions,
          source,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10::jsonb, $11, 'active')
        RETURNING *`,
        [
          patientId,
          prediction.risk_percentage,
          prediction.risk_level,
          prediction.expected_severity,
          prediction.confidence,
          prediction.hours_until_window,
          prediction.prediction_window_start,
          prediction.prediction_window_end,
          prediction.reason,
          JSON.stringify(prediction.recommended_actions),
          predictionSource
        ]
      );
      const savedPrediction = predictionResult.rows[0];
      const alerts = buildAlerts({
        prediction,
        medications: contextWithSummary.medications
      });

      for (const alert of alerts) {
        await client.query(
          `INSERT INTO prediction_alerts (
            prediction_id,
            patient_id,
            alert_time,
            minutes_until_window,
            message,
            medication_context,
            status
          )
          VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
          [
            savedPrediction.id,
            patientId,
            alert.alert_time,
            alert.minutes_until_window,
            alert.message,
            alert.medication_context
          ]
        );
      }

      await client.query("COMMIT");
      res.status(201).json({
        prediction: savedPrediction,
        alerts_created: alerts.length,
        source: predictionSource
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("[predictions] generate failed");
      console.error(`[predictions] ${error.message}`);
      res.status(500).json({ message: "Could not generate prediction" });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("[predictions] context lookup failed");
    console.error(`[predictions] ${error.message}`);
    res.status(500).json({ message: "Could not load patient prediction context" });
  }
});

router.get("/alerts/:patientId", async (req, res) => {
  const predictionResult = await query(
    `SELECT id
     FROM risk_predictions
     WHERE patient_id = $1 AND status = 'active'
     ORDER BY created_at DESC
     LIMIT 1`,
    [req.params.patientId]
  );

  const prediction = predictionResult.rows[0];

  if (!prediction) {
    return res.json({
      alerts: [],
      message: "No active prediction alerts"
    });
  }

  const alertsResult = await query(
    `SELECT
      id,
      prediction_id,
      patient_id,
      alert_time,
      minutes_until_window,
      message,
      medication_context,
      status,
      created_at
    FROM prediction_alerts
    WHERE prediction_id = $1
    ORDER BY alert_time ASC`,
    [prediction.id]
  );

  res.json({ alerts: alertsResult.rows });
});

router.patch("/alerts/:alertId/acknowledge", async (req, res) => {
  const alertId = alertIdSchema.parse(req.params.alertId);

  const result = await query(
    `UPDATE prediction_alerts
     SET status = 'acknowledged',
         acknowledged_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    [alertId]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ message: "Alert not found" });
  }

  res.json({ alert: result.rows[0] });
});

router.post("/alerts/:alertId/symptom-check", async (req, res) => {
  const alertId = alertIdSchema.parse(req.params.alertId);
  const payload = symptomCheckSchema.parse(req.body);

  const alertResult = await query(
    `SELECT id, patient_id
     FROM prediction_alerts
     WHERE id = $1`,
    [alertId]
  );

  const alert = alertResult.rows[0];
  if (!alert) {
    return res.status(404).json({ message: "Alert not found" });
  }

  // Ensure the client isn't accidentally updating a different patient.
  if (Number(alert.patient_id) !== Number(payload.patient_id)) {
    return res.status(403).json({ message: "Cannot update alert for another patient" });
  }

  const scoreColumn = symptomToScoreColumn(payload.symptom);
  if (!scoreColumn) {
    return res.status(400).json({ message: "Unsupported symptom type" });
  }

  const symptomInsertResult = await query(
    `INSERT INTO symptom_logs (patient_id, ${scoreColumn}, notes, created_at)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
     RETURNING *`,
    [payload.patient_id, payload.severity, payload.notes || ""]
  );

  const updatedAlertResult = await query(
    `UPDATE prediction_alerts
     SET status = 'symptom_checked',
         symptom_check_completed_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    [alertId]
  );

  const updatedAlert = updatedAlertResult.rows[0];
  if (!updatedAlert) {
    return res.status(404).json({ message: "Alert not found" });
  }

  res.json({
    alert: updatedAlert,
    symptom: symptomInsertResult.rows[0]
  });
});

router.post("/outcome", async (req, res) => {
  const payload = outcomeSchema.parse(req.body);
  const predictionResult = await query(
    `SELECT id
     FROM risk_predictions
     WHERE id = $1 AND patient_id = $2`,
    [payload.prediction_id, payload.patient_id]
  );

  if (!predictionResult.rows[0]) {
    return res.status(404).json({ message: "Prediction not found" });
  }

  const outcomeResult = await query(
    `INSERT INTO prediction_outcomes (
      prediction_id,
      patient_id,
      happened,
      actual_severity,
      notes
    )
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *`,
    [
      payload.prediction_id,
      payload.patient_id,
      payload.happened,
      payload.actual_severity ?? null,
      payload.notes
    ]
  );

  await query(
    `UPDATE risk_predictions
     SET status = $1
     WHERE id = $2 AND patient_id = $3`,
    [payload.happened ? "confirmed_true" : "confirmed_false", payload.prediction_id, payload.patient_id]
  );

  res.status(201).json({ outcome: outcomeResult.rows[0] });
});

export default router;
