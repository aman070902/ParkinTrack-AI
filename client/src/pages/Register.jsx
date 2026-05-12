import React from "react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { registerPatient } from "../api.js";

const medicationOptions = [
  "Levodopa / Carbidopa",
  "Dopamine agonists",
  "MAO-B inhibitors",
  "COMT inhibitors",
  "Amantadine",
  "Anticholinergics",
  "Duopa",
  "Apomorphine",
  "Safinamide",
  "Other"
];

const symptomOptions = [
  "Tremor",
  "Stiffness",
  "Slow movement",
  "Balance issues",
  "Sleep issues",
  "Freezing of gait",
  "Speech changes"
];

const severityLabels = {
  1: "1 - very mild / early",
  2: "2 - early",
  3: "3 - moderate",
  4: "4 - advanced",
  5: "5 - severe"
};

function MultiSelect({ label, options, selected, onToggle, searchable = false }) {
  const [search, setSearch] = useState("");
  const visibleOptions = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return options;
    }

    return options.filter((option) => option.toLowerCase().includes(query));
  }, [options, search]);

  return (
    <fieldset className="multi-select">
      <legend>{label}</legend>
      {searchable && (
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search options"
        />
      )}
      <div className="multi-select-options">
        {visibleOptions.map((option) => (
          <label className="check-option" key={option}>
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={() => onToggle(option)}
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    age: "",
    severity_stage: "",
    diagnosis_year: "",
    medications: [],
    main_symptoms: []
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function toggleList(field, value) {
    setForm((current) => {
      const isSelected = current[field].includes(value);
      return {
        ...current,
        [field]: isSelected
          ? current[field].filter((item) => item !== value)
          : [...current[field], value]
      };
    });
  }

  function validate() {
    if (!form.name.trim() || !form.email.trim() || !form.password || !form.age || !form.severity_stage || !form.diagnosis_year) {
      return "All profile fields are required.";
    }

    if (!/^\S+@\S+\.\S+$/.test(form.email)) {
      return "Enter a valid email address.";
    }

    if (form.password.length < 6) {
      return "Password must be at least 6 characters.";
    }

    const severity = Number(form.severity_stage);

    if (!Number.isInteger(severity) || severity < 1 || severity > 5) {
      return "Severity stage must be from 1 to 5.";
    }

    if (form.medications.length === 0) {
      return "Select at least one current medication.";
    }

    if (form.main_symptoms.length === 0) {
      return "Select at least one main symptom.";
    }

    return "";
  }

  async function submit(event) {
    event.preventDefault();
    const validationError = validate();

    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError("");

    try {
      await registerPatient({
        ...form,
        age: Number(form.age),
        severity_stage: Number(form.severity_stage),
        diagnosis_year: Number(form.diagnosis_year)
      });
      navigate("/login");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Registration failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-stack auth-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Patient Registration</p>
          <h2>Create a patient baseline</h2>
          <p>Register the starting Parkinson's profile used to personalize future tracking comparisons.</p>
        </div>
      </header>

      <form className="panel form-grid auth-form register-form" onSubmit={submit}>
        {error && <p className="error-text">{error}</p>}

        <div className="form-two-column">
          <label>
            Name
            <input name="name" value={form.name} onChange={updateField} required />
          </label>
          <label>
            Email
            <input name="email" type="email" value={form.email} onChange={updateField} required />
          </label>
          <label>
            Password
            <input name="password" type="password" minLength="6" value={form.password} onChange={updateField} required />
          </label>
          <label>
            Age
            <input name="age" type="number" min="1" value={form.age} onChange={updateField} required />
          </label>
          <label>
            Parkinson's severity stage
            <select name="severity_stage" value={form.severity_stage} onChange={updateField} required>
              <option value="">Select stage</option>
              {Object.entries(severityLabels).map(([value, label]) => (
                <option value={value} key={value}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            Diagnosis year
            <input name="diagnosis_year" type="number" min="1900" max={new Date().getFullYear()} value={form.diagnosis_year} onChange={updateField} required />
          </label>
        </div>

        <MultiSelect
          label="Current Parkinson's medications"
          options={medicationOptions}
          selected={form.medications}
          searchable
          onToggle={(option) => toggleList("medications", option)}
        />

        <MultiSelect
          label="Main symptoms"
          options={symptomOptions}
          selected={form.main_symptoms}
          onToggle={(option) => toggleList("main_symptoms", option)}
        />

        <button type="submit" disabled={saving}>{saving ? "Creating profile..." : "Register patient"}</button>
        <p className="auth-switch">Already registered? <Link to="/login">Log in</Link></p>
      </form>
    </div>
  );
}
