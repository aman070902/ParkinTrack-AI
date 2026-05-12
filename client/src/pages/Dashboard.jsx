import React from "react";
import { useEffect, useState } from "react";
import {
  getDoseLogs,
  generatePrediction,
  getInsightSummary,
  getLatestPrediction,
  getMedications,
  getMovementTests,
  getPatientSymptomLogs,
  getPredictionAlerts,
  acknowledgePredictionAlert,
  completePredictionAlertSymptomCheck,
  getSymptomLogs,
  getTodayDoses,
  submitPredictionOutcome,
  markDoseTaken
} from "../api.js";
import DoseCheckIn from "../components/DoseCheckIn.jsx";
import SymptomChart from "../components/SymptomChart.jsx";
import SymptomForm from "../components/SymptomForm.jsx";
import TimelineList from "../components/TimelineList.jsx";

const severityLabels = {
  1: "1 - very mild / early",
  2: "2 - early",
  3: "3 - moderate",
  4: "4 - advanced",
  5: "5 - severe"
};

function formatDateTime(value) {
  if (!value) {
    return "Not available";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function parseActions(actions) {
  if (Array.isArray(actions)) {
    return actions;
  }

  if (typeof actions === "string") {
    try {
      const parsed = JSON.parse(actions);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return actions ? [actions] : [];
    }
  }

  return [];
}

function formatPercent(value) {
  if (value === null || value === undefined || value === "") {
    return "Not available";
  }

  const number = Number(value);
  if (Number.isNaN(number)) {
    return "Not available";
  }

  const percent = number <= 1 ? number * 100 : number;
  return `${Math.round(percent)}%`;
}

function formatConfidence(value) {
  // Backend may return "0.65" (decimal) or "65" (already a percentage).
  return formatPercent(value);
}

function formatExpectedSeverity(value) {
  if (value === null || value === undefined || value === "") {
    return "Not available";
  }

  const number = Number(value);
  if (Number.isNaN(number)) {
    return "Not available";
  }

  return `${Math.round(number)} / 10`;
}

function formatTimeUntilWindow(prediction) {
  const hoursValue = prediction?.hours_until_window;
  const hours = Number(hoursValue);

  if (hoursValue !== null && hoursValue !== undefined && hoursValue !== "" && !Number.isNaN(hours)) {
    if (hours <= 0) {
      return "Starts in about 0 hours";
    }
    if (hours === 1) {
      return "Starts in about 1 hour";
    }
    return `Starts in about ${Math.round(hours)} hours`;
  }

  const start = prediction?.prediction_window_start;
  if (!start) {
    return "Time unavailable";
  }

  const startDate = new Date(start);
  if (Number.isNaN(startDate.getTime())) {
    return "Time unavailable";
  }

  const deltaMs = startDate.getTime() - Date.now();
  if (!Number.isFinite(deltaMs)) {
    return "Time unavailable";
  }

  const deltaMinutes = Math.round(deltaMs / 60000);
  if (deltaMinutes <= 0) {
    return "Starts in about 0 hours";
  }

  if (deltaMinutes < 90) {
    return `Starts in about ${Math.max(1, deltaMinutes)} minute${deltaMinutes === 1 ? "" : "s"}`;
  }

  const approxHours = Math.round(deltaMinutes / 60);
  if (approxHours <= 1) {
    return "Starts in about 1 hour";
  }
  return `Starts in about ${approxHours} hours`;
}

function normalizedRiskPercent(prediction) {
  if (!prediction) {
    return null;
  }

  const value = Number(prediction.risk_percentage);
  if (Number.isNaN(value)) {
    return null;
  }

  return value <= 1 ? value * 100 : value;
}

function getPredictionRiskTier(prediction) {
  if (!prediction) {
    return "low";
  }

  const pct = normalizedRiskPercent(prediction);
  const level = String(prediction.risk_level || "").toLowerCase();

  if ((pct !== null && pct >= 70) || level === "high") {
    return "high";
  }

  if (level === "low" || (pct !== null && pct < 40)) {
    return "low";
  }

  if (level === "moderate" || (pct !== null && pct >= 40)) {
    return "moderate";
  }

  return "low";
}

function shouldShowHighRiskBanner(prediction) {
  if (!prediction) {
    return false;
  }

  const pct = normalizedRiskPercent(prediction);
  const level = String(prediction.risk_level || "").toLowerCase();
  return level === "high" || (pct !== null && pct >= 70);
}

function predictionRiskPercentForMeter(prediction) {
  const pct = normalizedRiskPercent(prediction);
  if (pct === null) {
    return 0;
  }

  return Math.min(100, Math.max(0, Math.round(pct)));
}

function severityFilledBlocks(prediction) {
  const value = Number(prediction?.expected_severity);
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.min(10, Math.max(0, Math.round(value)));
}

function riskTierDisplayLabel(tier) {
  if (tier === "high") {
    return "High Risk";
  }

  if (tier === "moderate") {
    return "Moderate Risk";
  }

  return "Low Risk";
}

export default function Dashboard({ patient }) {
  const storedPatient = (() => {
    try {
      const raw = localStorage.getItem("patientProfile");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  })();

  const activePatient = patient || storedPatient;
  const activePatientId = activePatient?.id;

  const [data, setData] = useState({
    medications: [],
    doses: [],
    symptoms: [],
    movementTests: [],
    prediction: null,
    insight: null
  });
  const [loadError, setLoadError] = useState("");
  const [prediction, setPrediction] = useState(null);
  const [predictionAlerts, setPredictionAlerts] = useState([]);
  const [predictionLoading, setPredictionLoading] = useState(false);
  const [predictionError, setPredictionError] = useState("");
  const [predictionFetchWarning, setPredictionFetchWarning] = useState("");
  const [predictionActionError, setPredictionActionError] = useState("");

  const [symptomCheckAlertId, setSymptomCheckAlertId] = useState(null);
  const [symptomCheckSubmittingAlertId, setSymptomCheckSubmittingAlertId] = useState(null);
  const [symptomCheckForm, setSymptomCheckForm] = useState({
    symptom: "tremor",
    severity: 5,
    motor_state: "on",
    notes: ""
  });

  const [outcomeSubmitting, setOutcomeSubmitting] = useState(false);
  const [outcomeSuccess, setOutcomeSuccess] = useState("");
  const [outcomeError, setOutcomeError] = useState("");

  const [outcomeHappened, setOutcomeHappened] = useState("yes");
  const [outcomeSeverity, setOutcomeSeverity] = useState(5);
  const [outcomeNotes, setOutcomeNotes] = useState("");

  async function loadData() {
    try {
      setLoadError("");
      setPredictionFetchWarning("");
      let predictionWarning = "";
      const predictionRequest = activePatientId
        ? getLatestPrediction(activePatientId).catch(() => {
          predictionWarning = "Unable to load prediction data. Please make sure the backend is running.";
          return { prediction: null };
        })
        : Promise.resolve(null);
      const alertsRequest = activePatientId
        ? getPredictionAlerts(activePatientId).catch(() => {
          predictionWarning = "Unable to load prediction data. Please make sure the backend is running.";
          return { alerts: [] };
        })
        : Promise.resolve({ alerts: [] });
      const symptomsRequest = activePatientId
        ? getPatientSymptomLogs(activePatientId).catch(() => getSymptomLogs())
        : getSymptomLogs();
      const dosesRequest = activePatientId
        ? getTodayDoses(activePatientId).catch(() => getDoseLogs())
        : getDoseLogs();
      const [medications, doses, symptoms, movementTests, insight, predictionResponse, alertsResponse] = await Promise.all([
        getMedications(),
        dosesRequest,
        symptomsRequest,
        getMovementTests(),
        getInsightSummary(),
        predictionRequest,
        alertsRequest
      ]);
      const latestPrediction = predictionResponse && Object.prototype.hasOwnProperty.call(predictionResponse, "prediction")
        ? predictionResponse.prediction
        : predictionResponse;
      setData({
        medications,
        doses,
        symptoms,
        movementTests,
        insight,
        prediction: latestPrediction
      });
      setPrediction(latestPrediction || null);
      setPredictionAlerts(Array.isArray(alertsResponse?.alerts) ? alertsResponse.alerts : []);
      setPredictionFetchWarning(predictionWarning);
    } catch (requestError) {
      const isNetworkError = requestError.code === "ERR_NETWORK" || requestError.message === "Network Error";
      setLoadError(
        isNetworkError
          ? "Backend is not running. Please start the server on port 5001."
          : requestError.response?.data?.message || "Could not load dashboard data."
      );
    }
  }

  useEffect(() => {
    loadData();
  }, [activePatientId]);

  useEffect(() => {
    if (import.meta.env.DEV && prediction?.source) {
      console.log("Prediction source:", prediction.source);
    }
  }, [prediction?.id, prediction?.source]);

  const latestMovement = data.movementTests[0];
  const pastDueDoses = data.doses.filter((dose) => dose.status !== "upcoming");
  const takenDoses = data.doses.filter((dose) => dose.status === "taken");
  const scheduledMedicationCount = new Set(data.doses.map((dose) => dose.medication_id)).size;
  const adherence = pastDueDoses.length > 0 ? Math.round((takenDoses.length / pastDueDoses.length) * 100) : 0;

  async function handleMarkDoseTaken(dose) {
    try {
      setLoadError("");
      await markDoseTaken({
        patient_id: patient.id,
        medication_id: dose.medication_id,
        scheduled_time: dose.scheduled_time,
        scheduled_date: dose.scheduled_date
      });
      await loadData();
    } catch (requestError) {
      const isNetworkError = requestError.code === "ERR_NETWORK" || requestError.message === "Network Error";
      setLoadError(
        isNetworkError
          ? "Backend is not running. Please start the server on port 5001."
          : requestError.response?.data?.message || "Could not update dose."
      );
      throw requestError;
    }
  }

  async function handleGeneratePrediction() {
    if (predictionLoading) {
      return;
    }

    const patientId = activePatientId;

    if (!patientId) {
      setPredictionError("Unable to generate prediction: patient information is missing.");
      return;
    }

    setPredictionLoading(true);
    setPredictionError("");

    try {
      const result = await generatePrediction(patientId);
      const generated = result?.prediction ?? null;
      setPrediction(generated);
      setData((prev) => ({ ...prev, prediction: generated }));

      const alertsResult = await getPredictionAlerts(patientId);
      setPredictionAlerts(Array.isArray(alertsResult?.alerts) ? alertsResult.alerts : []);
    } catch (error) {
      console.error(error);
      const isNetworkError = error.code === "ERR_NETWORK" || error.message === "Network Error";
      setPredictionError(
        isNetworkError
          ? "Could not generate prediction right now. Please check that the backend is running on port 5001."
          : "Prediction Agent could not generate a forecast right now."
      );
    } finally {
      setPredictionLoading(false);
    }
  }

  async function refreshPredictionAlertsOnly() {
    const patientId = activePatientId;
    if (!patientId) return;

    const alertsResponse = await getPredictionAlerts(patientId);
    setPredictionAlerts(Array.isArray(alertsResponse?.alerts) ? alertsResponse.alerts : []);
  }

  async function refreshSymptomLogsOnly() {
    const patientId = activePatientId;
    if (!patientId) return;

    const symptoms = await getPatientSymptomLogs(patientId);
    setData((prev) => ({ ...prev, symptoms: Array.isArray(symptoms) ? symptoms : [] }));
  }

  async function refreshLatestPredictionAndAlerts() {
    const patientId = activePatientId;
    if (!patientId) return;

    const predictionResponse = await getLatestPrediction(patientId);
    const latestPrediction = predictionResponse && Object.prototype.hasOwnProperty.call(predictionResponse, "prediction")
      ? predictionResponse.prediction
      : predictionResponse;

    setPrediction(latestPrediction || null);
    setData((prev) => ({ ...prev, prediction: latestPrediction || null }));

    await refreshPredictionAlertsOnly();
  }

  async function handleAcknowledgeAlert(alertId) {
    setPredictionActionError("");
    try {
      await acknowledgePredictionAlert(alertId);
      await refreshPredictionAlertsOnly();
    } catch (error) {
      console.error(error);
      setPredictionActionError("Could not update prediction alert right now.");
    }
  }

  async function handleSubmitSymptomCheck(alertId) {
    setPredictionActionError("");
    setSymptomCheckSubmittingAlertId(alertId);
    try {
      await completePredictionAlertSymptomCheck(alertId, {
        patient_id: activePatientId,
        symptom: symptomCheckForm.symptom,
        severity: symptomCheckForm.severity,
        motor_state: symptomCheckForm.motor_state,
        notes: symptomCheckForm.notes
      });

      setSymptomCheckAlertId(null);
      setSymptomCheckSubmittingAlertId(null);
      await refreshPredictionAlertsOnly();
      await refreshSymptomLogsOnly();
    } catch (error) {
      console.error(error);
      setSymptomCheckSubmittingAlertId(null);
      setPredictionActionError("Could not update prediction alert right now.");
    }
  }

  async function handleSubmitPredictionOutcome() {
    setOutcomeError("");
    setOutcomeSuccess("");
    setPredictionActionError("");

    if (!prediction?.id || !activePatientId) return;

    setOutcomeSubmitting(true);
    try {
      await submitPredictionOutcome({
        prediction_id: prediction.id,
        patient_id: activePatientId,
        happened: outcomeHappened === "yes",
        actual_severity: outcomeSeverity,
        notes: outcomeNotes
      });

      setOutcomeSuccess("Outcome saved. Future predictions can use this feedback.");
      await refreshLatestPredictionAndAlerts();
    } catch (error) {
      console.error(error);
      setOutcomeError("Could not save prediction outcome right now.");
    } finally {
      setOutcomeSubmitting(false);
    }
  }

  const predictionReason = prediction?.reason || prediction?.explanation || "Prediction reason unavailable.";
  const recommendedActions = parseActions(prediction?.recommended_actions);
  const predictionRiskTier = getPredictionRiskTier(prediction);
  const predictionHighRiskBanner = shouldShowHighRiskBanner(prediction);
  const riskMeterPercent = predictionRiskPercentForMeter(prediction);
  const severityFilled = severityFilledBlocks(prediction);
  const firstPendingAlertId = predictionAlerts.find((a) => a.status === "pending")?.id ?? null;

  return (
    <div className="page-stack">
      {loadError && <p className="error-text">{loadError}</p>}

      <section
        className={`panel prediction-hero-card prediction-hero-card--risk-${predictionRiskTier} ${
          !prediction ? "prediction-hero-card--idle" : ""
        } ${predictionHighRiskBanner ? "prediction-hero-card--high-glow" : ""}`}
      >
        <div className="prediction-hero-header">
          <div className="prediction-hero-title-block">
            <p className="prediction-hero-eyebrow">Prediction Agent</p>
            <h2 className="prediction-hero-title">Parkinson Worsening Prediction Agent</h2>
            <p className="prediction-hero-subtitle">
              Analyzes medication adherence, symptom trends, movement data, and historical patterns to forecast short-term
              worsening risk.
            </p>
          </div>
          <div className="prediction-hero-cta">
            <button
              type="button"
              className="prediction-hero-primary-btn"
              onClick={handleGeneratePrediction}
              disabled={predictionLoading || !activePatientId}
            >
              {predictionLoading ? "Analyzing…" : "Run Prediction Agent"}
            </button>
            <p className="prediction-hero-cta-hint">
              Analyzes baseline, medication adherence, symptoms, movement data, and patient history.
            </p>
          </div>
        </div>

        {predictionLoading && (
          <p className="prediction-hero-loading muted">
            Analyzing patient baseline, medication adherence, symptom logs, and movement data...
          </p>
        )}

        {predictionError && <p className="error-text">{predictionError}</p>}
        {predictionFetchWarning && <p className="muted">{predictionFetchWarning}</p>}

        {!prediction && !predictionLoading ? (
          <div className="prediction-empty-state">
            <h3>No prediction generated yet.</h3>
            <p>Run the Prediction Agent to forecast the next possible Parkinson worsening window.</p>
            <p className="prediction-empty-state-detail muted">
              The agent analyzes baseline severity, medication adherence, symptom trends, movement scores, and historical
              patterns.
            </p>
          </div>
        ) : null}

        {prediction ? (
          <>
            {predictionHighRiskBanner ? (
              <div className="prediction-high-risk-banner" role="status">
                <strong className="prediction-high-risk-banner-title">High Risk Worsening Window Detected</strong>
                <p className="prediction-high-risk-banner-text">
                  The agent predicts an elevated chance of a possible worsening episode. Follow medication reminders,
                  complete check-ins, and contact a clinician if symptoms worsen.
                </p>
              </div>
            ) : null}

            <div className={`prediction-risk-label prediction-risk-label--${predictionRiskTier}`}>
              <span className="prediction-risk-label-text">{riskTierDisplayLabel(predictionRiskTier)}</span>
              <span className="prediction-risk-label-meta muted">
                Confidence {formatConfidence(prediction?.confidence)}
              </span>
            </div>

            <div className="prediction-risk-meter-wrap" key={prediction.id}>
              <div className="prediction-risk-meter-heading">
                <span>Risk Score</span>
                <span className="prediction-risk-meter-value">{formatPercent(prediction?.risk_percentage)}</span>
              </div>
              <div className="prediction-risk-meter-track" role="presentation">
                <div
                  className={`prediction-risk-meter-fill prediction-risk-meter-fill--${predictionRiskTier}`}
                  style={{ width: `${riskMeterPercent}%` }}
                />
              </div>
            </div>

            <div className="prediction-severity-block">
              <div className="prediction-severity-heading">
                <span>Expected Severity</span>
                <span className="prediction-severity-fraction">
                  {formatExpectedSeverity(prediction?.expected_severity)}
                </span>
              </div>
              <div
                className={`prediction-severity-dots prediction-severity-dots--${predictionRiskTier}`}
                aria-label={`Expected severity ${severityFilled} of 10`}
              >
                {Array.from({ length: 10 }, (_, index) => (
                  <span
                    key={`sev-${index}`}
                    className={`prediction-severity-dot ${index < severityFilled ? "is-filled" : ""}`}
                  />
                ))}
              </div>
            </div>

            <div
              className={`prediction-window-highlight ${
                predictionHighRiskBanner ? "prediction-window-highlight--high" : ""
              }`}
            >
              <span className="prediction-window-highlight-label">Predicted Risk Window</span>
              <p className="prediction-window-highlight-range">
                {formatDateTime(prediction?.prediction_window_start)} →{" "}
                {formatDateTime(prediction?.prediction_window_end)}
              </p>
              <p className="prediction-window-highlight-relative muted">{formatTimeUntilWindow(prediction)}</p>
              {predictionHighRiskBanner ? (
                <p className="prediction-window-highlight-attention">High attention recommended during this window.</p>
              ) : null}
            </div>

            <div className="prediction-meta prediction-meta--inline">
              <span>Status: {prediction?.status || "Not available"}</span>
            </div>

            <div className="prediction-hero-detail">
              <h3>Reason</h3>
              <p>{predictionReason}</p>
            </div>

            <div className="prediction-hero-detail">
              <h3>Recommended actions</h3>
              {recommendedActions.length > 0 ? (
                <div className="prediction-action-cards">
                  {recommendedActions.map((action, index) => (
                    <div className="prediction-action-card" key={`${action}-${index}`}>
                      <span className="prediction-action-card-check" aria-hidden>
                        ✓
                      </span>
                      <span className="prediction-action-card-text">{action}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No recommendations available.</p>
              )}
            </div>

            <div className="prediction-hero-detail">
              <h3>Prediction Alert Timeline</h3>
              {predictionActionError && <p className="error-text">{predictionActionError}</p>}
              {predictionAlerts.length > 0 ? (
                <div className="prediction-alerts prediction-alerts--timeline">
                  {predictionAlerts.slice(0, 4).map((alert) => (
                    <article
                      className={`prediction-alert prediction-alert--rich ${
                        alert.id != null && alert.id === firstPendingAlertId ? "prediction-alert--first-pending" : ""
                      }`}
                      key={alert.id || `${alert.alert_time}-${alert.minutes_until_window}`}
                    >
                      <div className="prediction-alert-row">
                        <div className="prediction-alert-primary">
                          <time className="prediction-alert-time">{formatDateTime(alert.alert_time)}</time>
                          <span className="prediction-alert-countdown muted">
                            {Number.isFinite(Number(alert.minutes_until_window))
                              ? `${Number(alert.minutes_until_window)} min until window`
                              : "Countdown unavailable"}
                          </span>
                        </div>
                        <span className={`alert-status alert-status--timeline ${alert.status || "pending"}`}>
                          {alert.status || "pending"}
                        </span>
                      </div>
                      <p className="prediction-alert-message">{alert.message}</p>
                      {alert.medication_context ? (
                        <p className="prediction-alert-med muted">
                          <span className="prediction-alert-med-label">Medication context:</span>{" "}
                          {alert.medication_context}
                        </p>
                      ) : null}

                      <div className="prediction-alert-actions">
                        {alert.status === "pending" ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => handleAcknowledgeAlert(alert.id)}
                            disabled={predictionLoading}
                          >
                            Acknowledge
                          </button>
                        ) : null}

                        {alert.status === "pending" || alert.status === "acknowledged" ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              setSymptomCheckAlertId(alert.id);
                              setSymptomCheckForm({
                                symptom: "tremor",
                                severity: 5,
                                motor_state: "on",
                                notes: ""
                              });
                            }}
                          >
                            Quick symptom check
                          </button>
                        ) : null}
                      </div>

                      {symptomCheckAlertId === alert.id ? (
                        <div className="symptom-check-form">
                          <div className="form-grid">
                            <label>
                              Symptom
                              <select
                                value={symptomCheckForm.symptom}
                                onChange={(e) => setSymptomCheckForm((prev) => ({ ...prev, symptom: e.target.value }))}
                              >
                                <option value="tremor">tremor</option>
                                <option value="stiffness">stiffness</option>
                                <option value="slow movement">slow movement</option>
                                <option value="balance">balance</option>
                                <option value="sleep">sleep</option>
                              </select>
                            </label>

                            <label>
                              Severity (1-10)
                              <input
                                type="number"
                                min="1"
                                max="10"
                                value={symptomCheckForm.severity}
                                onChange={(e) =>
                                  setSymptomCheckForm((prev) => ({
                                    ...prev,
                                    severity: e.target.value === "" ? "" : Number(e.target.value)
                                  }))
                                }
                              />
                            </label>

                            <label>
                              Motor state
                              <select
                                value={symptomCheckForm.motor_state}
                                onChange={(e) => setSymptomCheckForm((prev) => ({ ...prev, motor_state: e.target.value }))}
                              >
                                <option value="on">on</option>
                                <option value="wearing_off">wearing_off</option>
                                <option value="off">off</option>
                              </select>
                            </label>

                            <label style={{ gridColumn: "1 / -1" }}>
                              Notes (optional)
                              <textarea
                                rows={3}
                                value={symptomCheckForm.notes}
                                onChange={(e) => setSymptomCheckForm((prev) => ({ ...prev, notes: e.target.value }))}
                              />
                            </label>
                          </div>

                          <div className="button-group">
                            <button
                              type="button"
                              onClick={() => handleSubmitSymptomCheck(alert.id)}
                              disabled={symptomCheckSubmittingAlertId === alert.id}
                            >
                              {symptomCheckSubmittingAlertId === alert.id ? "Saving..." : "Submit symptom check"}
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setSymptomCheckAlertId(null)}
                              disabled={symptomCheckSubmittingAlertId === alert.id}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </article>
                  ))}
                  {predictionAlerts.length > 4 ? (
                    <p className="muted">More alerts will continue every 30 minutes until the predicted window.</p>
                  ) : null}
                </div>
              ) : (
                <p className="muted">No active prediction alerts yet.</p>
              )}

              <div className="dose-reminder-card prediction-outcome-card">
                <span>Prediction Outcome Check</span>
                <p>
                  After the predicted window, confirm whether the worsening episode happened. This feedback helps improve
                  future predictions.
                </p>

                <div className="form-grid">
                  <label>
                    Did worsening happen?
                    <select value={outcomeHappened} onChange={(e) => setOutcomeHappened(e.target.value)}>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </label>

                  <label>
                    Actual severity (1-10)
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={outcomeSeverity}
                      onChange={(e) => setOutcomeSeverity(e.target.value === "" ? "" : Number(e.target.value))}
                    />
                  </label>

                  <label style={{ gridColumn: "1 / -1" }}>
                    Notes (optional)
                    <textarea rows={3} value={outcomeNotes} onChange={(e) => setOutcomeNotes(e.target.value)} />
                  </label>
                </div>

                {outcomeError && <p className="error-text">{outcomeError}</p>}
                {outcomeSuccess && <p className="muted">{outcomeSuccess}</p>}

                <div className="button-group">
                  <button type="button" onClick={handleSubmitPredictionOutcome} disabled={outcomeSubmitting}>
                    {outcomeSubmitting ? "Saving..." : "Submit Outcome"}
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <header className="page-header hero-panel">
        <div>
          <p className="eyebrow">Daily Overview</p>
          <h2>Parkinson's medication and symptom command center</h2>
          <p>Track dose timing, symptom severity, movement changes, and AI-generated discussion points in one clinician-ready view.</p>
        </div>
        <div className="hero-actions">
          <div className="status-card">
            <span>AI safety mode</span>
            <strong>Tracking only</strong>
          </div>
          <div className="status-card subtle">
            <span>Latest movement</span>
            <strong>{latestMovement ? `${latestMovement.score}/100` : "No test"}</strong>
          </div>
        </div>
      </header>

      {patient && (
        <section className="panel patient-baseline">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Patient Baseline</p>
              <h2>{patient.name}</h2>
            </div>
            <span>{severityLabels[patient.severity_stage] || `Stage ${patient.severity_stage}`}</span>
          </div>
          <div className="baseline-grid">
            <div>
              <span>Diagnosis year</span>
              <strong>{patient.diagnosis_year}</strong>
            </div>
            <div>
              <span>Medications</span>
              <p>{patient.medications?.join(", ") || "None listed"}</p>
            </div>
            <div>
              <span>Symptoms</span>
              <p>{patient.main_symptoms?.join(", ") || "None listed"}</p>
            </div>
          </div>
          <p className="baseline-note">
            This baseline helps personalize Parkinson's risk prediction by comparing future webcam and symptom tracking data against the patient's initial condition.
          </p>
        </section>
      )}

      <section className="metrics-grid">
        <div className="metric metric-med">
          <span>Active meds</span>
          <strong>{scheduledMedicationCount}</strong>
          <p>Scheduled medications</p>
        </div>
        <div className="metric metric-dose">
          <span>Dose logs</span>
          <strong>{data.doses.length}</strong>
          <p>Total dose events today</p>
        </div>
        <div className="metric metric-symptom">
          <span>Symptom logs</span>
          <strong>{data.symptoms.length}</strong>
          <p>Severity and ON/OFF state</p>
        </div>
        <div className="metric metric-adherence">
          <span>Adherence</span>
          <strong>{adherence}%</strong>
          <p>Taken doses / past due doses</p>
        </div>
        <div className="metric metric-movement">
          <span>Latest movement</span>
          <strong>{latestMovement?.score ?? "--"}</strong>
          <p>{latestMovement?.tremorLevel || "Awaiting test"}</p>
        </div>
      </section>

      <section className="dashboard-grid dashboard-primary">
        <DoseCheckIn doses={data.doses} onMarkTaken={handleMarkDoseTaken} />
        <SymptomForm onLogged={loadData} />
      </section>

      <section className="dashboard-secondary">
        <section className="panel movement-snapshot premium-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Movement test</p>
              <h2>Latest webcam movement result</h2>
            </div>
            <span>{latestMovement?.tremorLevel || "No test"}</span>
          </div>
          {latestMovement ? (
            <>
              <div className="mini-score-row">
                <strong>{latestMovement.score}</strong>
                <div>
                  <span>/100 score</span>
                  <p>{latestMovement.durationSeconds}-second hand movement test with {latestMovement.confidence || "Medium"} confidence.</p>
                </div>
              </div>
              <p className="safety-note">
                This is not a diagnosis. Movement tracking is for symptom journaling and should be discussed with a licensed clinician.
              </p>
            </>
          ) : (
            <div className="empty-state compact">
              <span>Movement baseline</span>
              <h3>No movement test yet</h3>
              <p>Run a calibrated webcam test to add movement context to the dashboard and report.</p>
            </div>
          )}
        </section>

        {data.insight && (
          <section className="panel insight premium-section">
            <div className="section-heading">
              <div>
                <p className="eyebrow">AI summary</p>
                <h2>Clinician discussion signals</h2>
              </div>
              <span>Pattern support</span>
            </div>
            <p>{data.insight.summary}</p>
            <ul>
              {data.insight.patterns.map((pattern) => <li key={pattern}>{pattern}</li>)}
            </ul>
            <p className="safety-note">{data.insight.safetyNote}</p>
          </section>
        )}
      </section>

      <SymptomChart logs={data.symptoms} />
      <TimelineList doseLogs={data.doses} symptomLogs={data.symptoms} />
    </div>
  );
}
