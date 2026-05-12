# ParkinTrack MCP server (Streamable HTTP)

Independent MCP server for **Prompt Opinion** and other MCP clients. It proxies read/write operations to the main ParkinTrack API (`server` on port **5001**). It does **not** replace the Express backend.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/mcp` | Without `Mcp-Session-Id` and without `Accept: text/event-stream`: returns JSON discovery (tools list, hints). With session + SSE accept: MCP event stream. |
| POST | `/mcp` | JSON-RPC MCP messages (`initialize`, `tools/list`, `tools/call`, …). |
| DELETE | `/mcp` | Session teardown (with `Mcp-Session-Id`). |
| GET | `/health` | `{ "status": "ok" }` |

**Streamable HTTP:** POST requests must include:

`Accept: application/json, text/event-stream`

(Otherwise the transport responds `406 Not Acceptable`.)

## Environment

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3333` | Port for this MCP server |
| `PARKINTRACK_API_BASE` | `http://localhost:5001` | Main API base URL (no trailing slash). Also reads legacy `PARKINTRACK_API_BASE_URL`. |

## Run locally

Start the main API first, then:

```bash
cd mcp-server
npm install
npm run dev
```

Startup logs:

- `ParkinTrack MCP server running on port 3333`
- `MCP endpoint: http://localhost:3333/mcp`
- `Backend API: http://localhost:5001`

Quick checks:

```bash
curl http://localhost:3333/mcp
curl http://localhost:3333/health
```

Initialize (note `Accept`):

```bash
curl -sS -D - -X POST http://127.0.0.1:3333/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

Use the `mcp-session-id` response header on follow-up POSTs.

## Tools

All tools accept optional **`patient_id`** (number) and/or **`fhir_patient_id`** (string). If only `fhir_patient_id` is sent, the server resolves to **`patient_id = 5`** for the hackathon demo.

1. **`get_patient_context`** — Baseline (when patient matches `/api/users/demo` via weekly report), meds, symptom sample, movement summary, latest prediction preview. Uses `/api/symptoms/:id`, `/api/doses/today/:id`, `/api/predictions/latest/:id`, and `/api/reports/weekly` when applicable.
2. **`generate_worsening_prediction`** — `POST /api/predictions/generate/:patientId`; returns prediction fields + `alerts_created`.
3. **`get_prediction_alerts`** — `GET /api/predictions/alerts/:patientId`.
4. **`generate_clinician_handoff_summary`** — Aggregates latest prediction, alerts, symptoms, medications (weekly report when demo patient) into a short clinician-oriented summary.

## Expose with ngrok

```bash
ngrok http 3333
```

Use the HTTPS forwarding URL Prompt Opinion expects, e.g. `https://abc123.ngrok-free.app/mcp` (path **`/mcp`** preserved).

## Prompt Opinion

1. Add a **Streamable HTTP** (or “HTTP”) MCP server.
2. URL: `http://localhost:3333/mcp` (local) or your ngrok `https://…/mcp`.
3. Ensure the client sends the required **`Accept`** header pair if the UI exposes advanced / raw options; most MCP HTTP clients set this automatically.
4. After connecting, you should see the four tools above.

## Safety

Tool payloads are informational summaries for care-team workflows. They are **not** diagnoses or emergency triage instructions.
