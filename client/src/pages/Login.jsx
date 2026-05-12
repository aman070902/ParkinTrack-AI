import React from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { loginPatient } from "../api.js";

export default function Login({ onLogin }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    email: "",
    password: ""
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function validate() {
    if (!form.email.trim() || !form.password) {
      return "Email and password are required.";
    }

    if (!/^\S+@\S+\.\S+$/.test(form.email)) {
      return "Enter a valid email address.";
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
      const { token, patient } = await loginPatient(form);
      localStorage.setItem("authToken", token);
      localStorage.setItem("patientProfile", JSON.stringify(patient));
      onLogin?.(patient);
      navigate("/dashboard");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Login failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-stack auth-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Patient Login</p>
          <h2>Log in to your patient profile</h2>
          <p>Use your email and password to restore the baseline saved during registration.</p>
        </div>
      </header>

      <form className="panel form-grid auth-form" onSubmit={submit}>
        {error && <p className="error-text">{error}</p>}
        <label>
          Email
          <input name="email" type="email" value={form.email} onChange={updateField} required />
        </label>
        <label>
          Password
          <input name="password" type="password" value={form.password} onChange={updateField} required />
        </label>
        <button type="submit" disabled={saving}>{saving ? "Logging in..." : "Log in"}</button>
        <p className="auth-switch">Need a patient profile? <Link to="/register">Register</Link></p>
      </form>
    </div>
  );
}
