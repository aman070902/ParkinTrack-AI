export function buildSummary({ doseLogs, symptomLogs }) {
  const totalDoses = doseLogs.length;
  const takenDoses = doseLogs.filter((dose) => dose.status === "taken" || dose.medication_taken).length;
  const delayedDoses = doseLogs.filter((dose) => dose.status === "delayed").length;
  const adherence = totalDoses > 0 ? Math.round((takenDoses / totalDoses) * 100) : 0;

  const severityForLog = (log) => {
    if (typeof log.severity === "number") {
      return log.severity;
    }

    return Math.max(
      Number(log.tremor_score || 0),
      Number(log.stiffness_score || 0),
      Number(log.movement_score || 0),
      Number(log.balance_score || 0),
      Number(log.sleep_score || 0)
    );
  };
  const offLogs = symptomLogs.filter((log) => ["off", "wearing_off"].includes(log.motorState) || severityForLog(log) >= 3);
  const highSeverity = symptomLogs.filter((log) => severityForLog(log) >= 4);
  const averageSeverity =
    symptomLogs.length > 0
      ? symptomLogs.reduce((sum, log) => sum + severityForLog(log), 0) / symptomLogs.length
      : 0;

  const patterns = [];

  if (delayedDoses > 0 && offLogs.length > 0) {
    patterns.push("Delayed doses and OFF or wearing-off symptoms both appeared in this period.");
  }

  if (highSeverity.length > 0) {
    patterns.push(`${highSeverity.length} symptom logs had severity 4 or higher.`);
  }

  if (offLogs.length > 0) {
    patterns.push(`${offLogs.length} logs were marked as OFF or wearing off.`);
  }

  if (patterns.length === 0) {
    patterns.push("No strong symptom-medication pattern is visible yet. More logs will improve trend quality.");
  }

  return {
    summary:
      totalDoses === 0 && symptomLogs.length === 0
        ? "No medication or symptom logs have been recorded yet."
        : `During this period, ${totalDoses} dose logs and ${symptomLogs.length} symptom logs were recorded. Average symptom severity was ${averageSeverity.toFixed(
            1
          )} out of 5.`,
    adherence,
    patterns,
    doctorDiscussionPoints: patterns.map((pattern) => `Discuss this pattern with your clinician: ${pattern}`),
    safetyNote:
      "This summary is for tracking and discussion only. Do not change medication timing or dosage without a licensed clinician."
  };
}
