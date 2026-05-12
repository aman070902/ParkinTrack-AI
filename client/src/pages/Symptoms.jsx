import React from "react";
import { useEffect, useState } from "react";
import { getSymptomLogs } from "../api.js";
import SymptomChart from "../components/SymptomChart.jsx";
import SymptomForm from "../components/SymptomForm.jsx";

export default function Symptoms() {
  const [logs, setLogs] = useState([]);

  async function loadLogs() {
    setLogs(await getSymptomLogs());
  }

  useEffect(() => {
    loadLogs();
  }, []);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Symptoms</p>
          <h2>Log severity and ON/OFF state</h2>
          <p>Capture symptoms at the moment they happen so the weekly report has useful clinical context.</p>
        </div>
      </header>
      <SymptomForm onLogged={loadLogs} />
      <SymptomChart logs={logs} />
    </div>
  );
}
