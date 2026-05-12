import React from "react";
import { useState } from "react";
import { createSymptomLog } from "../api.js";

const symptomTypes = ["tremor", "rigidity", "bradykinesia", "dyskinesia", "freezing", "fatigue", "mood", "sleep", "nausea", "dizziness", "other"];
const motorStates = ["on", "wearing_off", "off", "dyskinesia"];

export default function SymptomForm({ onLogged }) {
  const [form, setForm] = useState({
    symptomType: "tremor",
    severity: 2,
    motorState: "wearing_off",
    notes: ""
  });

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    await createSymptomLog({
      ...form,
      severity: Number(form.severity),
      loggedAt: new Date()
    });
    setForm((current) => ({ ...current, notes: "" }));
    onLogged?.();
  }

  return (
    <form className="panel form-grid" onSubmit={submit}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Quick log</p>
          <h2>New symptom entry</h2>
        </div>
      </div>
      <label>
        Symptom
        <select name="symptomType" value={form.symptomType} onChange={updateField}>
          {symptomTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
      </label>
      <label>
        Severity: {form.severity}
        <input name="severity" type="range" min="0" max="5" value={form.severity} onChange={updateField} />
      </label>
      <label>
        Motor state
        <select name="motorState" value={form.motorState} onChange={updateField}>
          {motorStates.map((state) => <option key={state} value={state}>{state.replace("_", " ")}</option>)}
        </select>
      </label>
      <label>
        Notes
        <textarea name="notes" value={form.notes} onChange={updateField} rows="3" />
      </label>
      <button type="submit">Log symptom</button>
    </form>
  );
}
