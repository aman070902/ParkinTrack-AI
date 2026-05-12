import React from "react";
import { useState } from "react";

const defaultSchedule = "07:00,12:00,17:00";

export default function MedicationForm({ onCreate }) {
  const [form, setForm] = useState({
    name: "Carbidopa-Levodopa",
    dosage: "25/100 mg",
    instructions: "",
    schedule: defaultSchedule
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      await onCreate({
        name: form.name,
        dosage: form.dosage,
        instructions: form.instructions,
        schedule_times: form.schedule
      });
    } catch (requestError) {
      const isNetworkError = requestError.code === "ERR_NETWORK" || requestError.message === "Network Error";
      setError(
        isNetworkError
          ? "Backend is not running. Please start the server on port 5001."
          : requestError.response?.data?.message || "Could not save medication."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="panel form-grid" onSubmit={submit}>
      {error && <p className="error-text">{error}</p>}
      <label>
        Medication
        <input name="name" value={form.name} onChange={updateField} required />
      </label>
      <label>
        Dosage
        <input name="dosage" value={form.dosage} onChange={updateField} required />
      </label>
      <label>
        Schedule times
        <input name="schedule" value={form.schedule} onChange={updateField} placeholder={defaultSchedule} />
      </label>
      <label>
        Instructions
        <textarea name="instructions" value={form.instructions} onChange={updateField} rows="3" />
      </label>
      <button type="submit" disabled={saving}>{saving ? "Saving..." : "Add medication"}</button>
    </form>
  );
}
