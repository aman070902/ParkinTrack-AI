import React from "react";
import { useState } from "react";

const statusLabels = {
  upcoming: "Upcoming",
  due_now: "Due now",
  delayed: "Delayed",
  missed: "Missed",
  taken: "Taken"
};

export default function DoseCheckIn({ doses, onMarkTaken }) {
  const [movementReminder, setMovementReminder] = useState(null);
  const [savingDoseId, setSavingDoseId] = useState("");

  async function markTaken(dose) {
    setSavingDoseId(dose.id);
    try {
      await onMarkTaken(dose);
      setMovementReminder({
        medication: dose.medication_name,
        status: "taken"
      });
    } finally {
      setSavingDoseId("");
    }
  }

  const scheduled = doses || [];

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Medication adherence</p>
          <h2>Today's Doses</h2>
        </div>
        <span>{scheduled.length} scheduled</span>
      </div>
      {movementReminder && (
        <div className="dose-reminder-card">
          <span>Movement follow-up</span>
          <p>
            {movementReminder.medication} was marked {movementReminder.status}. Consider running a movement test 30-60 minutes after this dose to track response.
          </p>
        </div>
      )}
      <div className="dose-list">
        {scheduled.map((dose) => (
          <div className="dose-row" key={dose.id}>
            <div>
              <strong>{dose.scheduled_time}</strong>
              <p>{dose.medication_name} · {dose.dosage}</p>
              {dose.instructions && <p>{dose.instructions}</p>}
            </div>
            <div className="dose-actions">
              <span className={`dose-status ${dose.status}`}>{statusLabels[dose.status] || dose.status}</span>
              {dose.status !== "taken" && (
                <button onClick={() => markTaken(dose)} disabled={savingDoseId === dose.id}>
                  {savingDoseId === dose.id ? "Saving..." : "Mark taken"}
                </button>
              )}
            </div>
          </div>
        ))}
        {scheduled.length === 0 && (
          <div className="empty-state compact">
            <span>Dose check-in</span>
            <h3>No doses scheduled</h3>
            <p>Add a medication schedule to start tracking taken, delayed, and skipped doses.</p>
          </div>
        )}
      </div>
    </section>
  );
}
