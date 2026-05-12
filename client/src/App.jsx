import React from "react";
import { useState } from "react";
import { Navigate, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import AgentDemo from "./pages/AgentDemo.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Login from "./pages/Login.jsx";
import Medications from "./pages/Medications.jsx";
import MovementTest from "./pages/MovementTest.jsx";
import Register from "./pages/Register.jsx";
import Report from "./pages/Report.jsx";
import Symptoms from "./pages/Symptoms.jsx";
import Timeline from "./pages/Timeline.jsx";

function ProtectedRoute({ patient, children }) {
  return patient ? children : <Navigate to="/login" replace />;
}

export default function App() {
  const navigate = useNavigate();
  const [patient, setPatient] = useState(() => {
    const token = localStorage.getItem("authToken");
    const storedPatient = localStorage.getItem("patientProfile");

    if (!token || !storedPatient) {
      localStorage.removeItem("authToken");
      localStorage.removeItem("patientProfile");
      return null;
    }

    try {
      return JSON.parse(storedPatient);
    } catch {
      localStorage.removeItem("authToken");
      localStorage.removeItem("patientProfile");
      return null;
    }
  });

  function logout() {
    localStorage.removeItem("authToken");
    localStorage.removeItem("patientProfile");
    setPatient(null);
    navigate("/login");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <div className="brand-mark">P</div>
          <p className="eyebrow">Healthcare AI Hackathon</p>
          <h1>ParkinTrack AI</h1>
          <span>Medication, symptom, and movement journaling</span>
        </div>
        <nav>
          {patient ? (
            <>
              <NavLink to="/dashboard" data-icon="D">Dashboard</NavLink>
              <NavLink to="/medications" data-icon="M">Medications</NavLink>
              <NavLink to="/symptoms" data-icon="S">Symptoms</NavLink>
              <NavLink to="/movement-test" data-icon="V">Movement Test</NavLink>
              <NavLink to="/timeline" data-icon="T">Timeline</NavLink>
              <NavLink to="/report" data-icon="R">Report</NavLink>
              <NavLink to="/agent-demo" data-icon="A">Agent Demo</NavLink>
            </>
          ) : (
            <>
              <NavLink to="/login" data-icon="L">Login</NavLink>
              <NavLink to="/register" data-icon="P">Register</NavLink>
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <span>{patient ? patient.name : "Clinical safety mode"}</span>
          {patient ? (
            <button className="secondary sidebar-logout" type="button" onClick={logout}>Log out</button>
          ) : (
            <p className="safety-note">Tracking support only. Medication decisions belong with licensed clinicians.</p>
          )}
        </div>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to={patient ? "/dashboard" : "/login"} replace />} />
          <Route path="/login" element={<Login onLogin={setPatient} />} />
          <Route path="/register" element={<Register />} />
          <Route path="/dashboard" element={<ProtectedRoute patient={patient}><Dashboard patient={patient} /></ProtectedRoute>} />
          <Route path="/medications" element={<ProtectedRoute patient={patient}><Medications /></ProtectedRoute>} />
          <Route path="/symptoms" element={<ProtectedRoute patient={patient}><Symptoms /></ProtectedRoute>} />
          <Route path="/movement-test" element={<ProtectedRoute patient={patient}><MovementTest /></ProtectedRoute>} />
          <Route path="/timeline" element={<ProtectedRoute patient={patient}><Timeline /></ProtectedRoute>} />
          <Route path="/report" element={<ProtectedRoute patient={patient}><Report /></ProtectedRoute>} />
          <Route path="/agent-demo" element={<ProtectedRoute patient={patient}><AgentDemo /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to={patient ? "/dashboard" : "/login"} replace />} />
        </Routes>
      </main>
    </div>
  );
}
