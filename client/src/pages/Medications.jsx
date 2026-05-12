import React from "react";
import { useEffect, useState } from "react";
import { createMedication, getMedications } from "../api.js";
import MedicationForm from "../components/MedicationForm.jsx";

export default function Medications() {
  const [medications, setMedications] = useState([]);

  async function loadMedications() {
    setMedications(await getMedications());
  }

  async function handleCreate(payload) {
    await createMedication(payload);
    await loadMedications();
  }

  useEffect(() => {
    loadMedications();
  }, []);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Medication Plan</p>
          <h2>Manage scheduled medications</h2>
          <p>Keep the demo focused on timing, dose check-ins, and medication context.</p>
        </div>
      </header>
      <MedicationForm onCreate={handleCreate} />
      <section className="cards-grid">
        {medications.map((medication) => (
          <article className="panel med-card" key={medication._id}>
            <div>
              <h3>{medication.name}</h3>
              <p>{medication.dosage}</p>
            </div>
            <div className="pill-row">
              {medication.schedule.map((slot) => <span key={slot.time}>{slot.time}</span>)}
            </div>
            {medication.instructions && <p>{medication.instructions}</p>}
          </article>
        ))}
        {medications.length === 0 && (
          <div className="panel empty-state">
            <span>Medication schedule</span>
            <h3>No medications yet</h3>
            <p>Add the first medication above to unlock dose check-ins and timeline events.</p>
          </div>
        )}
      </section>
    </div>
  );
}
