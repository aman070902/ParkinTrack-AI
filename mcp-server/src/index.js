import { randomUUID } from "node:crypto";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { InMemoryEventStore } from "./inMemoryEventStore.js";

const apiBase =
  (process.env.PARKINTRACK_API_BASE || process.env.PARKINTRACK_API_BASE_URL || "http://localhost:5001").replace(
    /\/$/,
    ""
  );

const port = Number.parseInt(process.env.PORT || "3333", 10);
const DEMO_FALLBACK_PATIENT_ID = 5;

const patientToolInputSchema = z.object({
  patient_id: z.union([z.number(), z.string()]).optional().describe("ParkinTrack numeric patient id."),
  fhir_patient_id: z
    .string()
    .optional()
    .describe('FHIR-style patient reference (e.g. "Patient/tester"). For hackathon demo, maps to patient_id 5 when patient_id is omitted.')
});

async function fetchJson(path, init = {}) {
  const url = `${apiBase}${path.startsWith("/") ? path : `/${path}`}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.headers || {})
    }
  });

  const text = await response.text();
  let data;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const message = data?.message || data?.error || response.statusText || "Request failed";
    throw new Error(`${response.status} ${message} (${url})`);
  }

  return data;
}

async function fetchJsonOptional(path) {
  try {
    return await fetchJson(path);
  } catch {
    return null;
  }
}

function resolvePatientId(args = {}) {
  if (args.patient_id !== undefined && args.patient_id !== null && args.patient_id !== "") {
    const n = Number(args.patient_id);
    if (Number.isInteger(n) && n > 0) {
      return n;
    }
  }

  if (args.fhir_patient_id !== undefined && args.fhir_patient_id !== null && String(args.fhir_patient_id).trim() !== "") {
    return DEMO_FALLBACK_PATIENT_ID;
  }

  return DEMO_FALLBACK_PATIENT_ID;
}

function pickPredictionFields(prediction) {
  if (!prediction) {
    return null;
  }

  return {
    risk_percentage: prediction.risk_percentage,
    risk_level: prediction.risk_level,
    expected_severity: prediction.expected_severity,
    confidence: prediction.confidence,
    prediction_window_start: prediction.prediction_window_start,
    prediction_window_end: prediction.prediction_window_end,
    reason: prediction.reason ?? prediction.explanation,
    recommended_actions: prediction.recommended_actions,
    status: prediction.status
  };
}

function textResult(obj) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(obj, null, 2)
      }
    ]
  };
}

async function toolGetPatientContext(args) {
  const patientId = resolvePatientId(args);
  const demo = await fetchJson("/api/users/demo");
  const isDemoPatient = Number(demo.id) === patientId;

  const [symptoms, doseDay, latestWrap] = await Promise.all([
    fetchJson(`/api/symptoms/${patientId}`),
    fetchJson(`/api/doses/today/${patientId}`),
    fetchJsonOptional(`/api/predictions/latest/${patientId}`)
  ]);

  const symptomList = Array.isArray(symptoms) ? symptoms : [];
  const movementFromSymptoms = symptomList
    .filter((row) => row.webcam_score != null)
    .slice(0, 12)
    .map((row) => ({
      score: Number(row.webcam_score),
      loggedAt: row.created_at || row.loggedAt,
      notes: row.notes || ""
    }));

  let weekly = null;
  if (isDemoPatient) {
    weekly = await fetchJsonOptional("/api/reports/weekly");
  }

  const medsMap = new Map();
  for (const dose of doseDay?.doses || []) {
    if (dose.medication_name && !medsMap.has(dose.medication_name)) {
      medsMap.set(dose.medication_name, {
        name: dose.medication_name,
        dosage: dose.dosage,
        medication_id: dose.medication_id
      });
    }
  }

  const payload = {
    tool: "get_patient_context",
    patient_id: patientId,
    fhir_mapping:
      args.fhir_patient_id && (args.patient_id === undefined || args.patient_id === null || args.patient_id === "")
        ? { fhir_patient_id: args.fhir_patient_id, resolved_patient_id: patientId, note: "FHIR id mapped to demo patient_id for hackathon." }
        : undefined,
    patient_baseline: isDemoPatient && weekly?.user ? weekly.user : { id: patientId, note: "Use weekly report for full baseline when patient matches /api/users/demo." },
    medications:
      isDemoPatient && weekly?.medications?.length
        ? weekly.medications
        : [...medsMap.values()],
    symptoms_summary: {
      recent_log_count: symptomList.length,
      recent_sample: symptomList.slice(0, 8)
    },
    movement_summary: isDemoPatient && weekly?.latestMovementTest
      ? {
          source: "weekly_report",
          latest: weekly.latestMovementTest,
          count_in_window: weekly.movementTests?.length ?? 0
        }
      : {
          source: "symptom_logs_webcam_score",
          recent_scored_entries: movementFromSymptoms
        },
    latest_prediction: pickPredictionFields(latestWrap?.prediction),
    weekly_insight: weekly?.insight || null,
    data_sources: [
      isDemoPatient ? "/api/reports/weekly (when demo patient)" : null,
      `/api/symptoms/${patientId}`,
      `/api/doses/today/${patientId}`,
      `/api/predictions/latest/${patientId}`
    ].filter(Boolean),
    safety_note: "This is not a diagnosis. Review with a licensed clinician."
  };

  return textResult(payload);
}

async function toolGenerateWorseningPrediction(args) {
  const patientId = resolvePatientId(args);
  const url = `${apiBase}/api/predictions/generate/${patientId}`;
  const response = await fetch(url, { method: "POST", headers: { Accept: "application/json" } });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || `Prediction generate failed (${response.status})`);
  }

  return textResult({
    tool: "generate_worsening_prediction",
    patient_id: patientId,
    ...pickPredictionFields(data.prediction),
    alerts_created: data.alerts_created
  });
}

async function toolGetPredictionAlerts(args) {
  const patientId = resolvePatientId(args);
  const data = await fetchJson(`/api/predictions/alerts/${patientId}`);

  return textResult({
    tool: "get_prediction_alerts",
    patient_id: patientId,
    alerts: data.alerts || [],
    message: data.message
  });
}

async function toolGenerateClinicianHandoffSummary(args) {
  const patientId = resolvePatientId(args);
  const demo = await fetchJson("/api/users/demo");
  const isDemoPatient = Number(demo.id) === patientId;

  const [symptoms, doseDay, latestWrap, alertsWrap] = await Promise.all([
    fetchJson(`/api/symptoms/${patientId}`),
    fetchJson(`/api/doses/today/${patientId}`),
    fetchJsonOptional(`/api/predictions/latest/${patientId}`),
    fetchJsonOptional(`/api/predictions/alerts/${patientId}`)
  ]);

  let weekly = null;
  if (isDemoPatient) {
    weekly = await fetchJsonOptional("/api/reports/weekly");
  }

  const symptomList = Array.isArray(symptoms) ? symptoms : [];
  const pred = latestWrap?.prediction;
  const alerts = alertsWrap?.alerts || [];

  const lines = [
    `Clinician handoff — ParkinTrack (patient_id ${patientId})`,
    "",
    "Patient / context:",
    isDemoPatient && weekly?.user
      ? `- Name: ${weekly.user.name}, stage/severity index: ${weekly.user.severity_stage}, diagnosis year: ${weekly.user.diagnosis_year}`
      : `- Numeric patient_id ${patientId} (aggregate endpoints used; full baseline row when not demo may be limited without auth).`,
    "",
    "Medications:",
    ...(isDemoPatient && weekly?.medications?.length
      ? weekly.medications.map((m) => `- ${m.name}${m.dosage ? ` (${m.dosage})` : ""}`)
      : (doseDay?.doses || []).length
        ? [...new Map((doseDay.doses || []).map((d) => [d.medication_name, d.dosage])).entries()].map(([n, d]) => `- ${n}${d ? ` (${d})` : ""}`)
        : ["- (No scheduled meds returned for today)"]),
    "",
    "Recent symptoms (sample):",
    ...(symptomList.slice(0, 5).map((s) => `- ${s.symptomType || "entry"} severity ${s.severity} (${s.motorState || "motor n/a"}) @ ${s.created_at || s.loggedAt || ""}`)
      .length
      ? symptomList.slice(0, 5).map((s) => `- ${s.symptomType || "entry"} severity ${s.severity} (${s.motorState || "motor n/a"}) @ ${s.created_at || s.loggedAt || ""}`)
      : ["- None in sample"]),
    "",
    "Latest worsening prediction:",
    pred
      ? [
          `- Risk ${pred.risk_percentage}% (${pred.risk_level}), confidence ${pred.confidence}, expected severity ${pred.expected_severity}/10`,
          `- Window: ${pred.prediction_window_start} → ${pred.prediction_window_end}`,
          `- Reason: ${(pred.reason || pred.explanation || "").slice(0, 400)}${(pred.reason || pred.explanation || "").length > 400 ? "…" : ""}`
        ]
      : ["- No active/latest prediction returned."],
    "",
    "Prediction alerts (timeline):",
    ...(alerts.length ? alerts.map((a) => `- [${a.status}] ${a.alert_time}: ${a.message}`) : ["- No alerts"]),
    "",
    "Safety: trend and planning support only; not a diagnosis or emergency instruction."
  ];

  return textResult({
    tool: "generate_clinician_handoff_summary",
    patient_id: patientId,
    handoff_markdown: lines.join("\n"),
    structured: {
      patient_id: patientId,
      prediction: pickPredictionFields(pred),
      alerts,
      symptom_recent_count: symptomList.length,
      todays_dose_events: (doseDay?.doses || []).length
    }
  });
}

function createParkinTrackMcpServer() {
  const server = new McpServer(
    {
      name: "parkintrack-mcp",
      version: "0.2.0"
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.registerTool(
    "get_patient_context",
    {
      title: "Get patient context",
      description:
        "Returns patient baseline (when demo), medications, symptom sample, movement summary, and latest prediction preview from the ParkinTrack API.",
      inputSchema: patientToolInputSchema
    },
    async (args) => toolGetPatientContext(args)
  );

  server.registerTool(
    "generate_worsening_prediction",
    {
      title: "Generate worsening prediction",
      description: "Runs the Parkinson worsening Prediction Agent for a patient via POST /api/predictions/generate/:id.",
      inputSchema: patientToolInputSchema
    },
    async (args) => toolGenerateWorseningPrediction(args)
  );

  server.registerTool(
    "get_prediction_alerts",
    {
      title: "Get prediction alerts",
      description: "Returns the prediction alert timeline from GET /api/predictions/alerts/:patientId.",
      inputSchema: patientToolInputSchema
    },
    async (args) => toolGetPredictionAlerts(args)
  );

  server.registerTool(
    "generate_clinician_handoff_summary",
    {
      title: "Clinician handoff summary",
      description:
        "Builds a concise clinician-facing handoff from latest prediction, alerts, symptoms, and medications (weekly report when demo patient).",
      inputSchema: patientToolInputSchema
    },
    async (args) => toolGenerateClinicianHandoffSummary(args)
  );

  return server;
}

const transports = {};

function createMcpApplication() {
  const app = createMcpExpressApp({ host: "0.0.0.0" });

  app.get("/mcp", (req, res, next) => {
    const sessionId = req.headers["mcp-session-id"];
    const accept = req.headers.accept || "";

    if (!sessionId && !accept.includes("text/event-stream")) {
      return res.json({
        ok: true,
        service: "parkintrack-mcp",
        protocol: "MCP Streamable HTTP",
        mcp_post: `http://localhost:${port}/mcp`,
        hint: "Send JSON-RPC initialize (POST) to start a session; use Mcp-Session-Id on follow-up requests. For SSE stream, GET with Accept: text/event-stream and session id.",
        post_accept_header: "application/json, text/event-stream",
        tools: [
          "get_patient_context",
          "generate_worsening_prediction",
          "get_prediction_alerts",
          "generate_clinician_handoff_summary"
        ],
        backend: apiBase
      });
    }

    return next();
  });

  const mcpPostHandler = async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];

    try {
      let transport;

      if (sessionId && transports[sessionId]) {
        transport = transports[sessionId];
      } else if (!sessionId && isInitializeRequest(req.body)) {
        const eventStore = new InMemoryEventStore();
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          eventStore,
          enableJsonResponse: true,
          onsessioninitialized: (sid) => {
            transports[sid] = transport;
          }
        });

        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid && transports[sid]) {
            delete transports[sid];
          }
        };

        const server = createParkinTrackMcpServer();
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      if (sessionId && !transports[sessionId]) {
        res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32_001, message: "Session not found" },
          id: null
        });
        return;
      }

      if (!sessionId) {
        res.status(400).json({
          jsonrpc: "2.0",
          error: { code: -32_000, message: "Bad Request: Mcp-Session-Id required after initialize" },
          id: null
        });
        return;
      }

      transport = transports[sessionId];
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("[mcp] POST /mcp error:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32_603, message: "Internal server error" },
          id: null
        });
      }
    }
  };

  app.post("/mcp", mcpPostHandler);

  const mcpGetHandler = async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Invalid or missing Mcp-Session-Id (initialize with POST first).");
      return;
    }

    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  };

  app.get("/mcp", mcpGetHandler);

  app.delete("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"];
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send("Invalid or missing Mcp-Session-Id");
      return;
    }

    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "parkintrack-mcp" });
  });

  return app;
}

const app = createMcpApplication();

app.listen(port, "0.0.0.0", () => {
  console.log(`ParkinTrack MCP server running on port ${port}`);
  console.log(`MCP endpoint: http://localhost:${port}/mcp`);
  console.log(`Backend API: ${apiBase}`);
});

process.on("SIGINT", async () => {
  for (const sessionId of Object.keys(transports)) {
    try {
      await transports[sessionId].close();
    } catch {
      /* ignore */
    }
    delete transports[sessionId];
  }

  process.exit(0);
});
