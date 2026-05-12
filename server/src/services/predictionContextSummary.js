/**
 * Builds a compact summary for prediction agents (OpenAI + local fallback).
 * Does not include raw symptom rows or CSV payloads.
 */

function safeTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function symptomLogsInLastDays(logs, days) {
  if (!Array.isArray(logs) || logs.length === 0 || !Number.isFinite(days) || days <= 0) {
    return [];
  }

  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return logs.filter((log) => {
    const t = safeTime(log.created_at);
    return t !== null && t >= cutoff;
  });
}

function average(values) {
  const numericValues = values
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));

  if (numericValues.length === 0) {
    return null;
  }

  return numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length;
}

function symptomAverageFromLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    return null;
  }

  const values = logs.flatMap((log) => [
    log.tremor_score,
    log.stiffness_score,
    log.movement_score,
    log.balance_score,
    log.sleep_score
  ]);

  return average(values);
}

function averageWebcamFromLogs(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    return null;
  }

  const scores = logs
    .map((log) => Number(log.webcam_score))
    .filter((value) => Number.isFinite(value));

  return scores.length ? average(scores) : null;
}

function lowestSleepScore(logs) {
  if (!Array.isArray(logs) || logs.length === 0) {
    return null;
  }

  const sleepScores = logs
    .map((log) => Number(log.sleep_score))
    .filter((value) => Number.isFinite(value));

  if (sleepScores.length === 0) {
    return null;
  }

  return Math.min(...sleepScores);
}

function countSyntheticLabeledRows(logs, limit = 400) {
  if (!Array.isArray(logs)) return 0;
  let count = 0;
  const slice = logs.slice(0, limit);
  for (const log of slice) {
    const n = log.notes;
    if (typeof n === "string" && n.includes("[synthetic_csv_import]")) {
      count += 1;
    }
  }
  return count;
}

export function summarizePatientContextForLLM(context) {
  const patient = context.patient || {};
  const history =
    Array.isArray(context.symptomHistory) && context.symptomHistory.length > 0
      ? context.symptomHistory
      : context.symptomLogs || [];

  const logs30 = symptomLogsInLastDays(history, 30);
  const logs7 = symptomLogsInLastDays(history, 7);
  const recentSlice = history.slice(0, 24);

  const last30 = symptomAverageFromLogs(logs30.length ? logs30 : history);
  const last7 = symptomAverageFromLogs(logs7.length ? logs7 : history);
  const recent_symptom_average = symptomAverageFromLogs(recentSlice.length ? recentSlice : history);

  const missedToday = context.doseStatuses.filter((dose) => dose.status === "missed").length;
  const delayedToday = context.doseStatuses.filter((dose) => dose.status === "delayed").length;
  const takenToday = context.doseStatuses.filter((dose) => dose.status === "taken").length;

  const dose30 = context.doseStats30d || {};
  const taken30 = Number(dose30.taken) || 0;
  const missed30 = Number(dose30.missed) || 0;
  const delayed30 = Number(dose30.delayed) || 0;
  const denom = taken30 + missed30 + delayed30;
  const medication_adherence_30d =
    denom > 0 ? Math.round((taken30 / denom) * 100) : null;

  let trend_7d_vs_30d = "unknown";
  if (last7 != null && last30 != null) {
    const delta = last7 - last30;
    if (delta > 0.12) trend_7d_vs_30d = "rising";
    else if (delta < -0.12) trend_7d_vs_30d = "falling";
    else trend_7d_vs_30d = "stable";
  }

  const logsForSleep = logs7.length ? logs7 : history;
  const sleepMin = lowestSleepScore(logsForSleep);
  let sleep_trend = "unknown";
  if (sleepMin !== null) {
    if (sleepMin <= 4) sleep_trend = "low";
    else if (sleepMin >= 6) sleep_trend = "adequate";
    else sleep_trend = "moderate";
  }

  let historical_high_risk_window = "none";
  const hist = context.historicalRiskPredictions || [];
  let afternoonHits = 0;
  let syntheticCsvSnapshots = 0;
  let elevatedRiskSnapshots = 0;

  for (const row of hist) {
    if (row.source === "synthetic_csv") {
      syntheticCsvSnapshots += 1;
    }
    const rp = Number(row.risk_percentage);
    if (Number.isFinite(rp) && rp >= 70) {
      elevatedRiskSnapshots += 1;
    }
    const start = new Date(row.prediction_window_start);
    if (Number.isNaN(start.getTime())) continue;
    const hour = start.getHours();
    if (hour >= 11 && hour <= 17) afternoonHits += 1;
  }

  if (afternoonHits >= 3) {
    historical_high_risk_window = "afternoon";
  } else if (hist.length > 0) {
    historical_high_risk_window = "mixed";
  }

  const previous_outcomes = (context.previousOutcomes || []).slice(0, 5).map((o) => ({
    happened: Boolean(o.happened),
    actual_severity: o.actual_severity != null ? Number(o.actual_severity) : null,
    notes: typeof o.notes === "string" ? o.notes.slice(0, 240) : ""
  }));

  const movementTests = context.movementTests || [];
  const movementScores = movementTests
    .map((t) => (t.score != null ? Number(t.score) : NaN))
    .filter((n) => Number.isFinite(n));
  const movement_test_summary = {
    sample_count: movementTests.length,
    average_score: movementScores.length ? average(movementScores) : null,
    max_score: movementScores.length ? Math.max(...movementScores) : null
  };

  const latest = history[0] || null;
  const latest_symptom_scores = latest
    ? {
        tremor: latest.tremor_score != null ? Number(latest.tremor_score) : null,
        stiffness: latest.stiffness_score != null ? Number(latest.stiffness_score) : null,
        movement: latest.movement_score != null ? Number(latest.movement_score) : null,
        balance: latest.balance_score != null ? Number(latest.balance_score) : null,
        sleep: latest.sleep_score != null ? Number(latest.sleep_score) : null,
        webcam: latest.webcam_score != null ? Number(latest.webcam_score) : null,
        logged_at: latest.created_at
      }
    : null;

  const synthetic_labeled_symptom_rows = countSyntheticLabeledRows(history);

  return {
    patient: {
      id: patient.id,
      name: patient.name,
      age: patient.age != null ? Number(patient.age) : null,
      severity_stage: patient.severity_stage != null ? Number(patient.severity_stage) : null,
      diagnosis_year: patient.diagnosis_year != null ? Number(patient.diagnosis_year) : null,
      medications: Array.isArray(patient.medications) ? patient.medications : [],
      main_symptoms: Array.isArray(patient.main_symptoms) ? patient.main_symptoms : []
    },
    recent_summary: {
      recent_symptom_average: recent_symptom_average,
      last_7_days_symptom_average: last7,
      last_30_days_symptom_average: last30,
      trend_7d_vs_30d,
      today_missed_doses: missedToday,
      today_delayed_doses: delayedToday,
      today_taken_doses: takenToday,
      missed_doses_30d: missed30,
      delayed_doses_30d: delayed30,
      taken_doses_30d: taken30,
      medication_adherence_30d,
      average_webcam_score: averageWebcamFromLogs(logs7.length ? logs7 : history),
      sleep_trend: sleep_trend,
      historical_high_risk_window,
      previous_outcomes,
      movement_test_summary,
      latest_symptom_scores,
      symptom_log_sample_count: history.length,
      historical_risk_snapshot_count: hist.length,
      synthetic_csv_snapshot_count: syntheticCsvSnapshots,
      elevated_risk_snapshot_count: elevatedRiskSnapshots,
      synthetic_labeled_symptom_rows: synthetic_labeled_symptom_rows
    }
  };
}
