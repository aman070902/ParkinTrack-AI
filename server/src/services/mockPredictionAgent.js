function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function average(values) {
  const numericValues = values
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));

  if (numericValues.length === 0) {
    return 0;
  }

  return numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length;
}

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

function symptomAverageFromLogs(logs) {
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
  const scores = logs
    .map((log) => Number(log.webcam_score))
    .filter((value) => Number.isFinite(value));

  return scores.length ? average(scores) : 0;
}

function highestMovementScore(context) {
  const logs =
    Array.isArray(context.symptomHistory) && context.symptomHistory.length > 0
      ? context.symptomHistory
      : context.symptomLogs || [];

  const movementValues = [
    ...logs.map((log) => log.webcam_score),
    ...context.movementTests.map((test) => test.score),
    ...context.movementTests.map((test) => test.movement_score)
  ]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));

  if (movementValues.length === 0) {
    return 0;
  }

  return Math.max(...movementValues);
}

function lowestSleepScore(logs) {
  const sleepScores = logs
    .map((log) => Number(log.sleep_score))
    .filter((value) => Number.isFinite(value));

  if (sleepScores.length === 0) {
    return null;
  }

  return Math.min(...sleepScores);
}

function riskLevelFor(riskPercentage) {
  if (riskPercentage < 40) {
    return "low";
  }

  if (riskPercentage < 70) {
    return "moderate";
  }

  return "high";
}

function windowForRisk(riskLevel) {
  if (riskLevel === "high") {
    return { startsInHours: 3, durationHours: 3 };
  }

  if (riskLevel === "moderate") {
    return { startsInHours: 6, durationHours: 3 };
  }

  return { startsInHours: 12, durationHours: 2 };
}

function afternoonClusterCount(historicalRows) {
  if (!Array.isArray(historicalRows) || historicalRows.length === 0) {
    return 0;
  }

  let count = 0;
  for (const row of historicalRows) {
    const start = new Date(row.prediction_window_start);
    if (Number.isNaN(start.getTime())) {
      continue;
    }
    const hour = start.getHours();
    if (hour >= 11 && hour <= 17) {
      count += 1;
    }
  }
  return count;
}

function confidenceFor(context, agentSummary) {
  const summaryCount = agentSummary?.recent_summary?.symptom_log_sample_count;
  const historyCount =
    summaryCount != null && Number.isFinite(Number(summaryCount))
      ? Number(summaryCount)
      : (Array.isArray(context.symptomHistory) ? context.symptomHistory.length : 0);
  const dosePoints = context.doseStats30d?.total || 0;
  const historyRiskCount =
    agentSummary?.recent_summary?.historical_risk_snapshot_count ??
    (Array.isArray(context.historicalRiskPredictions) ? context.historicalRiskPredictions.length : 0);

  if (historyCount >= 120 && dosePoints >= 20) {
    return clamp(0.72 + (historyRiskCount >= 5 ? 0.04 : 0), 0.55, 0.86);
  }

  if (historyCount >= 40 && dosePoints >= 10) {
    return clamp(0.68 + (historyRiskCount >= 3 ? 0.03 : 0), 0.55, 0.84);
  }

  if (historyCount >= 10 || dosePoints >= 5) {
    return 0.65;
  }

  return 0.55;
}

function mockPredictionAgentFromSummary(context) {
  const s = context.agentSummary.recent_summary;
  const patient = context.patient || context.agentSummary.patient;

  const avg7 = Number(s.last_7_days_symptom_average) || 0;
  const avg30 = Number(s.last_30_days_symptom_average) || 0;

  const latestW = Number(s.latest_symptom_scores?.webcam);
  const latestM = Number(s.latest_symptom_scores?.movement);
  const mtMax = Number(s.movement_test_summary?.max_score);
  const movementScore = Math.max(
    Number.isFinite(latestW) ? latestW : 0,
    Number.isFinite(latestM) ? latestM : 0,
    Number.isFinite(mtMax) ? mtMax : 0
  );

  const missedToday = Number(s.today_missed_doses) || 0;
  const delayedToday = Number(s.today_delayed_doses) || 0;
  const missed30 = Number(s.missed_doses_30d) || 0;
  const delayed30 = Number(s.delayed_doses_30d) || 0;
  const taken30 = Number(s.taken_doses_30d) || 0;
  const denomAdherence = taken30 + missed30 + delayed30;
  const adherenceRate = denomAdherence > 0 ? taken30 / denomAdherence : null;

  const avgWebcam7 = Number(s.average_webcam_score) || 0;
  const afternoonClusters = afternoonClusterCount(context.historicalRiskPredictions || []);
  const confirmedWorsening = (context.previousOutcomes || []).filter((outcome) => outcome.happened).length;

  let sleepScore = null;
  if (s.sleep_trend === "low") sleepScore = 3;
  else if (s.sleep_trend === "moderate") sleepScore = 5;
  else if (s.sleep_trend === "adequate") sleepScore = 7;

  let risk = 18;
  risk += Number(patient.severity_stage || 0) * 7;
  risk += missedToday * 12;
  risk += delayedToday * 6;
  risk += missed30 * 1.2;
  risk += delayed30 * 0.8;

  if (adherenceRate !== null && adherenceRate < 0.75) {
    risk += Math.round((1 - adherenceRate) * 28);
  }

  risk += avg7 * 3.2;
  risk += Math.max(0, avg7 - avg30) * 6;

  if (movementScore >= 7 || movementScore >= 70) {
    risk += 10;
  }

  if (avgWebcam7 >= 55) {
    risk += 6;
  }

  if (sleepScore !== null && sleepScore <= 4) {
    risk += 8;
  }

  risk += confirmedWorsening * 6;

  if (afternoonClusters >= 3) {
    risk += 8;
  } else if (afternoonClusters >= 1) {
    risk += 4;
  }

  if ((context.historicalRiskPredictions || []).length >= 8) {
    risk += 5;
  }

  if (Number(s.synthetic_csv_snapshot_count) > 0 || Number(s.synthetic_labeled_symptom_rows) > 0) {
    risk += 3;
  }

  const riskPercentage = Math.round(clamp(risk, 5, 95));
  const riskLevel = riskLevelFor(riskPercentage);
  const expectedSeverity = Math.round(clamp(riskPercentage / 12, 1, 10));
  const confidence = confidenceFor(context, context.agentSummary);
  const window = windowForRisk(riskLevel);
  const now = new Date();
  const predictionWindowStart = new Date(now.getTime() + window.startsInHours * 60 * 60 * 1000);
  const predictionWindowEnd = new Date(predictionWindowStart.getTime() + window.durationHours * 60 * 60 * 1000);

  const reasons = [];

  if (s.trend_7d_vs_30d === "rising") {
    reasons.push("the last 7 days show rising symptom intensity versus the prior 30-day average");
  } else if (avg7 > 0) {
    reasons.push(`recent symptom intensity averages about ${avg7.toFixed(1)} across tracked dimensions`);
  }

  if (missedToday > 0 || delayedToday > 0) {
    reasons.push(`${missedToday} missed and ${delayedToday} delayed dose events for today's schedule`);
  }

  if (missed30 > 0 || delayed30 > 0) {
    reasons.push(`${missed30} missed and ${delayed30} delayed dose events in the last 30 days`);
  }

  if (adherenceRate !== null && adherenceRate < 0.8) {
    reasons.push(`30-day medication adherence is about ${Math.round(adherenceRate * 100)}% for logged scheduled doses`);
  }

  if (movementScore >= 7 || movementScore >= 70 || avgWebcam7 >= 55) {
    reasons.push("movement and webcam tracking suggest reduced stability compared with calmer periods");
  }

  if (s.sleep_trend === "low") {
    reasons.push("sleep scores have been running low");
  }

  if (confirmedWorsening > 0) {
    reasons.push("prior confirmed worsening outcomes are on record");
  }

  if (afternoonClusters >= 3) {
    reasons.push("historical snapshots often cluster elevated risk in the afternoon");
  } else if ((context.historicalRiskPredictions || []).length > 0) {
    reasons.push("historical monitoring includes multiple elevated-risk snapshots");
  }

  if (patient.severity_stage >= 3) {
    reasons.push(`baseline stage ${patient.severity_stage}`);
  }

  const reason =
    reasons.length > 0
      ? `${reasons.join(", ")}, suggesting a ${riskLevel} risk window for a possible worsening episode.`
      : "Limited recent tracking data suggests a low risk window, but more symptom and dose records will improve confidence.";

  return {
    risk_percentage: riskPercentage,
    risk_level: riskLevel,
    expected_severity: expectedSeverity,
    confidence,
    hours_until_window: window.startsInHours,
    prediction_window_start: predictionWindowStart.toISOString(),
    prediction_window_end: predictionWindowEnd.toISOString(),
    reason,
    recommended_actions: [
      "Confirm the next scheduled medication dose.",
      "Complete a symptom check in 30 minutes.",
      "Ask a caregiver to check in before the predicted risk window.",
      "Avoid physically demanding tasks during the predicted window.",
      "Contact a clinician if symptoms worsen or do not improve."
    ]
  };
}

export function mockPredictionAgent(context) {
  if (context.agentSummary) {
    return mockPredictionAgentFromSummary(context);
  }

  const history = Array.isArray(context.symptomHistory) && context.symptomHistory.length > 0
    ? context.symptomHistory
    : context.symptomLogs;

  const logs30 = symptomLogsInLastDays(history, 30);
  const logs7 = symptomLogsInLastDays(history, 7);

  const avg30 = symptomAverageFromLogs(logs30.length ? logs30 : history);
  const avg7 = symptomAverageFromLogs(logs7.length ? logs7 : history);

  const missedToday = context.doseStatuses.filter((dose) => dose.status === "missed").length;
  const delayedToday = context.doseStatuses.filter((dose) => dose.status === "delayed").length;

  const dose30 = context.doseStats30d || { taken: 0, delayed: 0, missed: 0, total: 0 };
  const missed30 = Number(dose30.missed) || 0;
  const delayed30 = Number(dose30.delayed) || 0;
  const taken30 = Number(dose30.taken) || 0;
  const denomAdherence = taken30 + missed30 + delayed30;
  const adherenceRate = denomAdherence > 0 ? taken30 / denomAdherence : null;

  const movementScore = highestMovementScore({
    ...context,
    symptomHistory: history,
    symptomLogs: history
  });
  const sleepScore = lowestSleepScore(logs7.length ? logs7 : history);
  const confirmedWorsening = context.previousOutcomes.filter((outcome) => outcome.happened).length;

  const avgWebcam7 = averageWebcamFromLogs(logs7.length ? logs7 : history);
  const afternoonClusters = afternoonClusterCount(context.historicalRiskPredictions || []);

  let risk = 18;
  risk += Number(context.patient.severity_stage || 0) * 7;
  risk += missedToday * 12;
  risk += delayedToday * 6;
  risk += missed30 * 1.2;
  risk += delayed30 * 0.8;

  if (adherenceRate !== null && adherenceRate < 0.75) {
    risk += Math.round((1 - adherenceRate) * 28);
  }

  risk += avg7 * 3.2;
  risk += Math.max(0, avg7 - avg30) * 6;

  if (movementScore >= 7 || movementScore >= 70) {
    risk += 10;
  }

  if (avgWebcam7 >= 55) {
    risk += 6;
  }

  if (sleepScore !== null && sleepScore <= 4) {
    risk += 8;
  }

  risk += confirmedWorsening * 6;

  if (afternoonClusters >= 3) {
    risk += 8;
  } else if (afternoonClusters >= 1) {
    risk += 4;
  }

  if ((context.historicalRiskPredictions || []).length >= 8) {
    risk += 5;
  }

  const riskPercentage = Math.round(clamp(risk, 5, 95));
  const riskLevel = riskLevelFor(riskPercentage);
  const expectedSeverity = Math.round(clamp(riskPercentage / 12, 1, 10));
  const confidence = confidenceFor(context, context.agentSummary);
  const window = windowForRisk(riskLevel);
  const now = new Date();
  const predictionWindowStart = new Date(now.getTime() + window.startsInHours * 60 * 60 * 1000);
  const predictionWindowEnd = new Date(predictionWindowStart.getTime() + window.durationHours * 60 * 60 * 1000);

  const reasons = [];

  if (logs7.length > 0 && logs30.length > 0 && avg7 > avg30 + 0.15) {
    reasons.push("the last 7 days show rising tremor, stiffness, and movement scores versus the prior 30-day average");
  } else if (avg7 > 0) {
    reasons.push(`recent symptom intensity averages about ${avg7.toFixed(1)} across tracked dimensions`);
  }

  if (missedToday > 0 || delayedToday > 0) {
    reasons.push(`${missedToday} missed and ${delayedToday} delayed dose events for today's schedule`);
  }

  if (missed30 > 0 || delayed30 > 0) {
    reasons.push(`${missed30} missed and ${delayed30} delayed dose events in the last 30 days`);
  }

  if (adherenceRate !== null && adherenceRate < 0.8) {
    reasons.push(`30-day medication adherence is about ${Math.round(adherenceRate * 100)}% for logged scheduled doses`);
  }

  if (movementScore >= 7 || movementScore >= 70 || avgWebcam7 >= 55) {
    reasons.push("movement and webcam tracking suggest reduced stability compared with calmer periods");
  }

  if (sleepScore !== null && sleepScore <= 4) {
    reasons.push("sleep scores have been running low");
  }

  if (confirmedWorsening > 0) {
    reasons.push("prior confirmed worsening outcomes are on record");
  }

  if (afternoonClusters >= 3) {
    reasons.push("prior synthetic history shows high-risk windows often cluster in the afternoon");
  } else if ((context.historicalRiskPredictions || []).length > 0) {
    reasons.push("imported synthetic history includes multiple elevated-risk snapshots");
  }

  if (context.patient.severity_stage >= 3) {
    reasons.push(`baseline stage ${context.patient.severity_stage}`);
  }

  const reason =
    reasons.length > 0
      ? `${reasons.join(", ")}, suggesting a ${riskLevel} risk window for a possible worsening episode.`
      : "Limited recent tracking data suggests a low risk window, but more symptom and dose records will improve confidence.";

  return {
    risk_percentage: riskPercentage,
    risk_level: riskLevel,
    expected_severity: expectedSeverity,
    confidence,
    hours_until_window: window.startsInHours,
    prediction_window_start: predictionWindowStart.toISOString(),
    prediction_window_end: predictionWindowEnd.toISOString(),
    reason,
    recommended_actions: [
      "Confirm the next scheduled medication dose.",
      "Complete a symptom check in 30 minutes.",
      "Ask a caregiver to check in before the predicted risk window.",
      "Avoid physically demanding tasks during the predicted window.",
      "Contact a clinician if symptoms worsen or do not improve."
    ]
  };
}
