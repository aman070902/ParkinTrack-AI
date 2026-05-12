import React from "react";
import { useEffect, useState } from "react";
import { getDoseLogs, getSymptomLogs } from "../api.js";
import TimelineList from "../components/TimelineList.jsx";

export default function Timeline() {
  const [doseLogs, setDoseLogs] = useState([]);
  const [symptomLogs, setSymptomLogs] = useState([]);

  useEffect(() => {
    Promise.all([getDoseLogs(), getSymptomLogs()]).then(([doses, symptoms]) => {
      setDoseLogs(doses);
      setSymptomLogs(symptoms);
    });
  }, []);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Clinical Timeline</p>
          <h2>Medication and symptom events</h2>
          <p>Review the day as a sequence of doses, delays, symptoms, and motor-state changes.</p>
        </div>
      </header>
      <TimelineList doseLogs={doseLogs} symptomLogs={symptomLogs} />
    </div>
  );
}
