import React from "react";

function isValidDate(value) {
  if (!value) {
    return false;
  }

  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

function safeTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function formatDate(value) {
  if (!isValidDate(value)) {
    return "Not available";
  }

  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function todayScheduledDateTime(time) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }

  const today = new Date().toISOString().slice(0, 10);
  return `${today}T${time}:00`;
}

function doseDate(log) {
  return (
    log.scheduled_datetime ||
    log.scheduledFor ||
    log.takenAt ||
    log.taken_at ||
    (log.scheduled_time ? todayScheduledDateTime(log.scheduled_time) : null) ||
    log.created_at ||
    null
  );
}

function symptomDate(log) {
  return log.loggedAt || log.created_at || null;
}

export default function TimelineList({ doseLogs, symptomLogs }) {
  const events = [
    ...(doseLogs || []).map((log) => {
      const date = doseDate(log);
      const medicationName = log.medication?.name || log.medication_name || "Medication";
      const scheduledLabel = formatDate(date);

      return {
        id: log._id || log.id,
        type: "dose",
        date,
        title: `${log.status || "scheduled"} dose`,
        detail: `${medicationName} scheduled at ${scheduledLabel}`
      };
    }),
    ...(symptomLogs || []).map((log) => ({
      id: log._id || log.id,
      type: "symptom",
      date: symptomDate(log),
      title: `${log.symptomType || "Symptom"} · severity ${log.severity ?? log.tremor_score ?? log.stiffness_score ?? log.movement_score ?? "n/a"}`,
      detail: `${(log.motorState || "tracking").replace("_", " ")}${log.notes ? ` · ${log.notes}` : ""}`
    }))
  ].sort((a, b) => safeTime(b.date) - safeTime(a.date));

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Event stream</p>
          <h2>Timeline</h2>
        </div>
        <span>{events.length} events</span>
      </div>
      <div className="timeline">
        {events.map((event) => (
          <article className={`timeline-item ${event.type}`} key={`${event.type}-${event.id}`}>
            <time>{formatDate(event.date)}</time>
            <strong>{event.title}</strong>
            <p>{event.detail}</p>
          </article>
        ))}
        {events.length === 0 && (
          <div className="empty-state compact">
            <span>Timeline</span>
            <h3>No recent timeline activity yet.</h3>
            <p>Log a dose or symptom to build a clinician-ready medication and symptom history.</p>
          </div>
        )}
      </div>
    </section>
  );
}
