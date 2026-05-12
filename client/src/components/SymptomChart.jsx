import React from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function SymptomChart({ logs }) {
  const data = logs
    .slice()
    .reverse()
    .map((log) => ({
      time: new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(log.loggedAt)),
      severity: log.severity,
      symptom: log.symptomType
    }));

  return (
    <section className="panel chart-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Trend view</p>
          <h2>Symptom Severity</h2>
        </div>
        <span>0-5 scale</span>
      </div>
      {data.length > 0 ? (
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.18)" />
            <XAxis dataKey="time" tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
            <YAxis domain={[0, 5]} tick={{ fill: "#8fa7a0" }} axisLine={{ stroke: "rgba(148, 163, 184, 0.24)" }} />
            <Tooltip
              contentStyle={{
                background: "#111d22",
                border: "1px solid rgba(45, 212, 191, 0.28)",
                borderRadius: 8,
                color: "#edfdf8"
              }}
              labelStyle={{ color: "#9ee8d8" }}
            />
            <Line type="monotone" dataKey="severity" stroke="#2dd4bf" strokeWidth={3} dot={{ fill: "#2dd4bf", stroke: "#0b1518", strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="empty-state compact chart-empty">
          <span>Severity trend</span>
          <h3>No symptom data yet</h3>
          <p>Log a symptom to populate the trend chart for the hackathon demo.</p>
        </div>
      )}
    </section>
  );
}
