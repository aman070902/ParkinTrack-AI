/**
 * Imports synthetic CSV history for the "tester" demo patient into PostgreSQL.
 *
 * CSV path: server/data/tester_parkintrack_1_month_synthetic_data.csv
 *
 * Usage:
 *   npm run import:synthetic --prefix server
 *   IMPORT_PATIENT_ID=5 npm run import:synthetic --prefix server
 *   node scripts/importSyntheticHistory.js --patient-id=5
 */

import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { connectDatabase, pool } from "../src/config/db.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CSV_RELATIVE = path.join("..", "data", "tester_parkintrack_1_month_synthetic_data.csv");
const SYNTHETIC_NOTE_PREFIX = "[synthetic_csv_import]";
const MED_NAME_SUFFIX = " [synthetic_import]";

function parseCliPatientId() {
  const arg = process.argv.find((a) => a.startsWith("--patient-id="));
  if (arg) {
    const id = Number(arg.split("=")[1]);
    if (Number.isInteger(id) && id > 0) return id;
  }
  const envId = process.env.IMPORT_PATIENT_ID;
  if (envId) {
    const id = Number(envId);
    if (Number.isInteger(id) && id > 0) return id;
  }
  return null;
}

/** Minimal RFC-style CSV row parser (handles quoted fields with commas). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        const next = text[i + 1];
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      continue;
    }

    if (c === ",") {
      row.push(field);
      field = "";
      continue;
    }

    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    field += c;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) {
      rows.push(row);
    }
  }

  return rows;
}

function toObject(header, cells) {
  const obj = {};
  header.forEach((key, idx) => {
    obj[key.trim()] = cells[idx] !== undefined ? cells[idx].trim() : "";
  });
  return obj;
}

function num(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseRowTimestamp(ts) {
  if (!ts) return null;
  const normalized = ts.includes("T") ? ts : ts.replace(" ", "T");
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateOnly(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatHHMM(d) {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function defaultDosageForMedication(name) {
  if (!name) return "Demo dose";
  if (name.toLowerCase().includes("carbidopa") || name.toLowerCase().includes("levodopa")) {
    return "25/100 mg";
  }
  return "Demo dose";
}

function parseRiskWindowOnDay(dayDate, windowStr) {
  if (!windowStr || windowStr.toLowerCase() === "none") {
    return null;
  }

  const parts = windowStr.split("-").map((p) => p.trim());
  if (parts.length < 2) return null;

  const dateStr = formatDateOnly(dayDate);
  const start = parts[0];
  const end = parts[parts.length - 1];

  const [sh, sm] = start.split(":").map((x) => Number(x));
  const [eh, em] = end.split(":").map((x) => Number(x));
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return null;

  const startIso = `${dateStr}T${String(sh).padStart(2, "0")}:${String(Number.isFinite(sm) ? sm : 0).padStart(2, "0")}:00`;
  const endIso = `${dateStr}T${String(eh).padStart(2, "0")}:${String(Number.isFinite(em) ? em : 0).padStart(2, "0")}:00`;

  const ws = new Date(startIso);
  const we = new Date(endIso);
  if (Number.isNaN(ws.getTime()) || Number.isNaN(we.getTime())) return null;
  return { start: ws, end: we };
}

async function resolvePatientId(client, preferredId) {
  if (preferredId) {
    const byId = await client.query("SELECT id FROM patients WHERE id = $1", [preferredId]);
    if (byId.rows[0]) return byId.rows[0].id;
  }

  const byTester = await client.query(
    `SELECT id FROM patients
     WHERE LOWER(TRIM(name)) = 'tester'
        OR LOWER(TRIM(email)) = LOWER('tester@gmail.com')
     ORDER BY id ASC
     LIMIT 1`
  );
  if (byTester.rows[0]) return byTester.rows[0].id;

  const hash = bcrypt.hashSync("123456", 10);
  const meds = JSON.stringify(["Carbidopa-Levodopa", "COMT inhibitors", "Safinamide"]);
  const syms = JSON.stringify(["tremor", "stiffness", "slow movement", "balance"]);
  const inserted = await client.query(
    `INSERT INTO patients (
       name, email, password_hash, age, severity_stage, diagnosis_year, medications, main_symptoms
     )
     VALUES ('tester', 'tester@gmail.com', $1, 65, 4, 2026, $2::jsonb, $3::jsonb)
     RETURNING id`,
    [hash, meds, syms]
  );
  return inserted.rows[0].id;
}

async function cleanupSyntheticData(client, patientId) {
  await client.query(
    `DELETE FROM prediction_alerts
     WHERE prediction_id IN (
       SELECT id FROM risk_predictions WHERE patient_id = $1 AND source = 'synthetic_csv'
     )`,
    [patientId]
  );

  await client.query("DELETE FROM risk_predictions WHERE patient_id = $1 AND source = 'synthetic_csv'", [patientId]);

  await client.query(
    `DELETE FROM symptom_logs
     WHERE patient_id = $1
       AND (notes LIKE $2 OR notes LIKE $3)`,
    [patientId, `${SYNTHETIC_NOTE_PREFIX}%`, `%${SYNTHETIC_NOTE_PREFIX}%`]
  );

  await client.query(
    `DELETE FROM medications
     WHERE patient_id = $1
       AND name LIKE $2`,
    [patientId, `%${MED_NAME_SUFFIX}`]
  );
}

async function main() {
  const csvPath = path.resolve(__dirname, CSV_RELATIVE);
  const preferredId = parseCliPatientId();

  await connectDatabase();
  const raw = await fs.readFile(csvPath, "utf8");
  const table = parseCsv(raw);
  if (table.length < 2) {
    console.error("CSV is empty or invalid.");
    process.exitCode = 1;
    return;
  }

  const header = table[0];
  const dataRows = table.slice(1).map((cells) => toObject(header, cells));

  const client = await pool.connect();
  let symptomInserted = 0;
  let doseInserted = 0;
  let riskInserted = 0;

  try {
    await client.query("BEGIN");

    const patientId = await resolvePatientId(client, preferredId);
    await cleanupSyntheticData(client, patientId);

    const medTimes = new Map();
    for (const row of dataRows) {
      const scheduled = String(row.medication_scheduled || "").trim();
      const medName = (row.medication_name || "").trim();
      if (scheduled !== "1" || !medName) continue;

      const ts = parseRowTimestamp(row.timestamp);
      if (!ts) continue;

      const timeKey = formatHHMM(ts);
      if (!medTimes.has(medName)) {
        medTimes.set(medName, new Set());
      }
      medTimes.get(medName).add(timeKey);
    }

    const medIdByBaseName = new Map();
    for (const [baseName, times] of medTimes) {
      const displayName = `${baseName}${MED_NAME_SUFFIX}`;
      const scheduleSlots = [...times]
        .sort()
        .map((t) => ({ time: t, label: "" }));

      const inserted = await client.query(
        `INSERT INTO medications (patient_id, name, dosage, instructions, schedule_times, active)
         VALUES ($1, $2, $3, 'Imported from synthetic CSV for demo history.', $4::jsonb, true)
         RETURNING id`,
        [patientId, displayName, defaultDosageForMedication(baseName), JSON.stringify(scheduleSlots)]
      );
      medIdByBaseName.set(baseName, inserted.rows[0].id);
    }

    for (const row of dataRows) {
      const ts = parseRowTimestamp(row.timestamp);
      if (!ts) continue;

      const tremor = num(row.tremor_score);
      const stiffness = num(row.stiffness_score);
      const movement = num(row.slow_movement_score);
      const balance = num(row.balance_score);
      const sleep = num(row.sleep_quality_score);
      const webcam = num(row.webcam_movement_score);
      const riskPct = num(row.risk_percentage);
      const motor = (row.motor_state || "").trim() || "unknown";
      const medName = (row.medication_name || "").trim();
      const medStatus = (row.medication_status || "").trim();

      const notes = `${SYNTHETIC_NOTE_PREFIX} motor_state=${motor}; medication_name=${medName || "n/a"}; medication_status=${medStatus || "n/a"}; delay_minutes=${row.delay_minutes || ""}`;

      await client.query(
        `INSERT INTO symptom_logs (
           patient_id, tremor_score, stiffness_score, movement_score, balance_score, sleep_score,
           webcam_score, risk_score, notes, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [patientId, tremor, stiffness, movement, balance, sleep, webcam, riskPct, notes, ts]
      );
      symptomInserted += 1;

      const scheduled = String(row.medication_scheduled || "").trim();
      if (scheduled === "1" && medName && medStatus !== "not_scheduled") {
        const medId = medIdByBaseName.get(medName);
        if (medId) {
          const scheduledDate = formatDateOnly(ts);
          const scheduledTime = formatHHMM(ts);
          let status = medStatus.toLowerCase();
          if (!["taken", "delayed", "missed"].includes(status)) {
            status = "taken";
          }

          let takenAt = null;
          if (status === "taken" || status === "delayed") {
            const delayM = num(row.delay_minutes) || 0;
            takenAt = new Date(ts.getTime() + delayM * 60 * 1000);
          }

          await client.query(
            `INSERT INTO dose_logs (patient_id, medication_id, scheduled_date, scheduled_time, status, taken_at, created_at)
             VALUES ($1, $2, $3::date, $4, $5, $6, $7)
             ON CONFLICT (patient_id, medication_id, scheduled_date, scheduled_time)
             DO UPDATE SET status = EXCLUDED.status, taken_at = EXCLUDED.taken_at, created_at = EXCLUDED.created_at`,
            [patientId, medId, scheduledDate, scheduledTime, status, takenAt, ts]
          );
          doseInserted += 1;
        }
      }

      const worsening = String(row.worsening_next_48h || "").trim() === "1";
      const riskVal = riskPct ?? 0;
      if (worsening || riskVal >= 70) {
        const dayDate = ts;
        let window = parseRiskWindowOnDay(dayDate, row.predicted_high_risk_window);
        if (!window) {
          const inferredStart = new Date(dayDate);
          inferredStart.setHours(13, 0, 0, 0);
          const inferredEnd = new Date(dayDate);
          inferredEnd.setHours(17, 0, 0, 0);
          window = { start: inferredStart, end: inferredEnd };
        }

        const expectedSeverity = Math.min(10, Math.max(1, Math.round(riskVal / 12)));
        const rec = (row.recommended_action || "").trim();
        const recommended = JSON.stringify(rec ? [rec] : []);

        const reason = `Synthetic history row (${formatDateOnly(ts)}): risk ${riskVal}%, level ${row.risk_level || "n/a"}, motor ${motor}.`;

        await client.query(
          `INSERT INTO risk_predictions (
             patient_id, risk_percentage, risk_level, expected_severity, confidence, hours_until_window,
             prediction_window_start, prediction_window_end, reason, explanation, recommended_actions, source, status, created_at
           )
           VALUES ($1, $2, $3, $4, 0.72, 0, $5, $6, $7, $7, $8::jsonb, 'synthetic_csv', 'historical', $9)`,
          [
            patientId,
            riskVal,
            (row.risk_level || "moderate").toLowerCase(),
            expectedSeverity,
            window.start,
            window.end,
            reason,
            recommended,
            ts
          ]
        );
        riskInserted += 1;
      }
    }

    await client.query("COMMIT");

    console.log(`[importSyntheticHistory] patient_id=${patientId}`);
    console.log(`[importSyntheticHistory] CSV rows (data): ${dataRows.length}`);
    console.log(`[importSyntheticHistory] symptom_logs inserted: ${symptomInserted}`);
    console.log(`[importSyntheticHistory] dose_logs upserts attempted: ${doseInserted}`);
    console.log(`[importSyntheticHistory] risk_predictions (synthetic_csv) inserted: ${riskInserted}`);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("[importSyntheticHistory] Import failed");
    console.error(error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
