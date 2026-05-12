import React from "react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { getWeeklyReport } from "../api.js";

const chartColors = {
  taken: "#2dd4bf",
  delayed: "#f59e0b",
  skipped: "#f97316",
  missed: "#ef4444"
};

function formatDate(value) {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatDateTime(value) {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function formatTime(value) {
  const date = new Date(value);

  if (!value || Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

function getDoseTime(dose) {
  const date = new Date(dose.takenAt || dose.scheduledFor || dose.medication_time || dose.created_at);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildMovementMedicationInsight(movementTests, doseLogs) {
  const relevantDoses = doseLogs.filter((dose) => ["taken", "delayed"].includes(dose.status));
  const pairs = movementTests.flatMap((test) => {
    const testTime = new Date(test.timestamp).getTime();
    if (!test.timestamp || Number.isNaN(testTime)) {
      return [];
    }

    return relevantDoses
      .map((dose) => {
        const doseTime = getDoseTime(dose)?.getTime();
        if (!doseTime) {
          return null;
        }
        const minutesFromDose = (testTime - doseTime) / 60000;
        return { test, dose, minutesFromDose };
      })
      .filter(Boolean)
      .filter(({ minutesFromDose }) => Math.abs(minutesFromDose) <= 120);
  });

  if (pairs.length < 2) {
    return "Not enough movement tests near dose times to infer a pattern.";
  }

  const before = pairs.filter(({ minutesFromDose }) => minutesFromDose < 0);
  const after = pairs.filter(({ minutesFromDose }) => minutesFromDose >= 30 && minutesFromDose <= 90);

  if (before.length > 0 && after.length > 0) {
    const beforeAverage = before.reduce((sum, pair) => sum + pair.test.score, 0) / before.length;
    const afterAverage = after.reduce((sum, pair) => sum + pair.test.score, 0) / after.length;
    const direction = afterAverage >= beforeAverage ? "improved after" : "was lower after";
    return `Movement score ${direction} nearby taken or delayed doses across this report window.`;
  }

  const afternoonBefore = before.filter(({ dose }) => {
    const hour = getDoseTime(dose)?.getHours();
    return hour >= 12 && hour < 17;
  });

  if (afternoonBefore.length > 0) {
    return "Movement score was recorded before an afternoon dose. Add a post-dose test to compare response.";
  }

  return "Movement tests were recorded near medication times, but more before-and-after pairs are needed to infer a trend.";
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) {
    return null;
  }

  const item = payload[0].payload;

  return (
    <div className="chart-tooltip">
      <strong>{label || item.label}</strong>
      {item.symptom && <p>{item.symptom}: severity {item.severity}/5</p>}
      {item.score !== undefined && (
        <>
          <p>Movement score: {item.score}/100</p>
          <p>Tremor: {item.tremorLevel} · Confidence: {item.confidence}</p>
          {item.qualityFlags && <p>Quality flags: {item.qualityFlags}</p>}
          {item.notes && <p>Notes: {item.notes}</p>}
        </>
      )}
      {item.status && <p>{item.status}: {item.count}</p>}
    </div>
  );
}

export default function Report() {
  const [report, setReport] = useState(null);

  useEffect(() => {
    getWeeklyReport().then(setReport);
  }, []);

  const analytics = useMemo(() => {
    if (!report) {
      return null;
    }

    const doseLogs = report.doseLogs || [];
    const symptomLogs = report.symptomLogs || [];
    const movementTests = report.movementTests || [];

    const adherenceData = ["taken", "delayed", "skipped", "missed"].map((status) => ({
      status,
      label: status.charAt(0).toUpperCase() + status.slice(1),
      count: doseLogs.filter((dose) => dose.status === status).length
    }));

    const symptomTrend = symptomLogs
      .slice()
      .reverse()
      .map((log) => ({
        time: formatDateTime(log.loggedAt || log.created_at),
        severity: Number(log.severity ?? log.tremor_score ?? log.stiffness_score ?? log.movement_score ?? log.balance_score ?? log.sleep_score ?? 0),
        symptom: log.symptomType || "Symptom",
        motorState: log.motorState || "tracking"
      }));

    const movementTrend = movementTests
      .slice()
      .reverse()
      .map((test) => ({
        time: formatDateTime(test.timestamp || test.created_at),
        score: Number(test.score ?? test.webcam_score ?? 0),
        tremorLevel: test.tremorLevel || "Tracked",
        confidence: test.confidence || "Medium",
        qualityFlags: Array.isArray(test.qualityFlags) && test.qualityFlags.length ? test.qualityFlags.join(", ") : "None",
        notes: test.notes || ""
      }));

    return {
      adherenceData,
      symptomTrend,
      movementTrend,
      movementInsight: buildMovementMedicationInsight(movementTests, doseLogs)
    };
  }, [report]);

  if (!report || !analytics) {
    return (
      <div className="page-stack">
        <div className="panel empty-state">
          <span>Doctor report</span>
          <h3>Preparing report</h3>
          <p>Loading medication, dose, symptom, and movement summaries.</p>
        </div>
      </div>
    );
  }

  const delayedOrSkipped = analytics.adherenceData
    .filter((item) => ["delayed", "skipped"].includes(item.status))
    .reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="page-stack report-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Doctor Report</p>
          <h2>{formatDate(report.startDate)} to {formatDate(report.endDate)}</h2>
          <p>A weekly tracking summary for reviewing medication timing, symptom severity, and webcam movement trends with a licensed clinician.</p>
        </div>
        <button onClick={() => window.print()}>Print</button>
      </header>

      <section className="cards-grid">
        <div className="metric metric-med">
          <span>Medications</span>
          <strong>{report.medications.length}</strong>
          <p>Active prescriptions tracked</p>
        </div>
        <div className="metric metric-dose">
          <span>Dose logs</span>
          <strong>{report.doseLogs.length}</strong>
          <p>{delayedOrSkipped} delayed or skipped</p>
        </div>
        <div className="metric metric-symptom">
          <span>Symptom logs</span>
          <strong>{report.symptomLogs.length}</strong>
          <p>0-5 severity entries</p>
        </div>
        <div className="metric metric-adherence">
          <span>Adherence</span>
          <strong>{report.insight.adherence}%</strong>
          <p>Based on taken doses</p>
        </div>
        <div className="metric metric-movement">
          <span>Movement tests</span>
          <strong>{report.movementTests?.length ?? 0}</strong>
          <p>{report.latestMovementTest ? `Latest ${report.latestMovementTest.score}/100` : "No saved tests"}</p>
        </div>
      </section>

      <section className="report-grid">
        <section className="panel insight premium-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Summary</p>
              <h2>Clinician discussion signals</h2>
            </div>
            <span>Tracking only</span>
          </div>
          <p>{report.insight.summary}</p>
          <ul>
            {report.insight.doctorDiscussionPoints.map((point) => <li key={point}>{point}</li>)}
          </ul>
          <p className="safety-note">{report.insight.safetyNote}</p>
        </section>

        <section className="panel premium-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Movement vs medication</p>
              <h2>Timing pattern insight</h2>
            </div>
            <span>Trend only</span>
          </div>
          <p className="insight-callout">{analytics.movementInsight}</p>
          <p className="safety-note">This is not a diagnosis. Review movement and medication patterns with a licensed clinician. Do not change medication dosing from this report.</p>
        </section>
      </section>

      <section className="report-chart-grid">
        <section className="panel chart-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Medication adherence</p>
              <h2>Dose status counts</h2>
            </div>
            <span>Delayed and skipped visible</span>
          </div>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={analytics.adherenceData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <YAxis allowDecimals={false} tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                {analytics.adherenceData.map((entry) => <Cell key={entry.status} fill={chartColors[entry.status]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="panel chart-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Medication mix</p>
              <h2>Adherence distribution</h2>
            </div>
            <span>{report.doseLogs.length} logs</span>
          </div>
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie
                data={analytics.adherenceData.filter((item) => item.count > 0)}
                dataKey="count"
                nameKey="label"
                innerRadius={62}
                outerRadius={98}
                paddingAngle={4}
              >
                {analytics.adherenceData.filter((item) => item.count > 0).map((entry) => <Cell key={entry.status} fill={chartColors[entry.status]} />)}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="adherence-legend">
            {analytics.adherenceData.map((item) => (
              <span key={item.status} style={{ "--legend-color": chartColors[item.status] }}>
                {item.label}: {item.count}
              </span>
            ))}
          </div>
        </section>
      </section>

      <section className="panel chart-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Symptom trend</p>
            <h2>Severity over time</h2>
          </div>
          <span>0-5 scale</span>
        </div>
        {analytics.symptomTrend.length > 0 ? (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={analytics.symptomTrend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="time" tick={{ fill: "#8fa7a0", fontSize: 12 }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <YAxis domain={[0, 5]} tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <Tooltip content={<ChartTooltip />} />
              <Line type="monotone" dataKey="severity" stroke="#2dd4bf" strokeWidth={3} dot={{ fill: "#2dd4bf", stroke: "#0b1518", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="empty-state compact chart-empty">
            <span>Symptoms</span>
            <h3>No symptom logs in this report window</h3>
            <p>Log symptoms to populate severity trends for the next summary.</p>
          </div>
        )}
      </section>

      <section className="panel chart-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Movement trend</p>
            <h2>Webcam movement scores over time</h2>
          </div>
          <span>0-100 score</span>
        </div>
        {analytics.movementTrend.length > 0 ? (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={analytics.movementTrend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="time" tick={{ fill: "#8fa7a0", fontSize: 12 }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <YAxis domain={[0, 100]} tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
              <Tooltip content={<ChartTooltip />} />
              <Line type="monotone" dataKey="score" stroke="#86efac" strokeWidth={3} dot={{ fill: "#86efac", stroke: "#0b1518", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="empty-state compact chart-empty">
            <span>Movement tests</span>
            <h3>No movement tests in this report window</h3>
            <p>Run webcam tests at different times of day to compare morning, afternoon, and evening movement patterns.</p>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Movement history</p>
            <h2>All saved movement tests in this window</h2>
          </div>
          <span>{report.movementTests?.length ?? 0} tests</span>
        </div>
        {report.movementTests?.length > 0 ? (
          <div className="report-history">
            {report.movementTests.map((test) => (
              <article className="report-history-item" key={test._id || test.id}>
                <div>
                  <time>{formatDate(test.timestamp || test.created_at)} · {formatTime(test.timestamp || test.created_at)}</time>
                  <strong>{test.score ?? test.webcam_score ?? "--"}/100</strong>
                  <p>{test.tremorLevel || "Tracked"} tremor · {test.confidence || "Medium"} confidence · {test.durationSeconds || "Pending"}s test</p>
                  {Array.isArray(test.qualityFlags) && test.qualityFlags.length > 0 && <p>Quality flags: {test.qualityFlags.join(", ")}</p>}
                  {test.notes && <p>Notes: {test.notes}</p>}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted">No movement tests were saved during this report period.</p>
        )}
        <p className="safety-note">This is not a diagnosis. Review with a licensed clinician.</p>
      </section>
    </div>
  );
}
