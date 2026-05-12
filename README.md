# ParkinTrack AI

ParkinTrack AI is a full-stack hackathon app for Parkinson's medication, symptom, movement-test, and prediction tracking. It helps patients and caregivers log doses, symptom severity, ON/OFF periods, movement observations, and notes, then surfaces clinician-friendly summaries and safety-conscious trend insights.

The app is intentionally safety-conscious: it tracks patterns and creates discussion points, but it does not diagnose, prescribe, or recommend medication changes.

## Tech Stack

- Frontend: React, Vite, React Router, Axios
- Backend: Node.js, Express
- Database: PostgreSQL
- Optional AI: OpenAI API for prediction generation, with a built-in mock fallback when no API key is configured
- Styling: Plain CSS with responsive layouts

## Project Structure

```txt
parkintrack-ai/
  client/               React frontend
  server/               Express API
  mcp-server/           MCP stdio server for healthcare agents
  package.json          Root scripts
  README.md
```

## Environment Files

Do not commit real `.env` files. Use the examples as templates:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Important server settings:

```txt
PORT=5001
DATABASE_URL=postgres://postgres:postgres@localhost:5432/parkintrack_ai
CLIENT_ORIGIN=http://localhost:5173
JWT_SECRET=replace-me-for-local-dev
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
```

If `OPENAI_API_KEY` is unset, the server uses the mock prediction agent.

## API Overview

Base API URL in local development:

```txt
http://localhost:5001/api
```

Available resources:

- `GET /health`
- `GET /api/users/demo`
- `GET /api/medications`
- `POST /api/medications`
- `PATCH /api/medications/:id`
- `DELETE /api/medications/:id`
- `GET /api/doses`
- `POST /api/doses`
- `GET /api/symptoms`
- `POST /api/symptoms`
- `GET /api/movement-tests`
- `POST /api/movement-tests`
- `GET /api/insights/summary`
- `GET /api/reports/weekly`

The MVP uses a seeded demo user so the hackathon flow works without authentication.

## Local Setup

1. Install all dependencies:

```bash
npm install
npm run install:all
```

2. Create local environment files:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

3. Create the PostgreSQL database:

```bash
createdb parkintrack_ai
psql parkintrack_ai -f server/sql/schema.sql
```

4. Optionally seed demo data:

```bash
npm run seed --prefix server
```

5. Run the app:

```bash
npm run dev
```

Frontend:

```txt
http://localhost:5173
```

Backend:

```txt
http://localhost:5001
```

## Troubleshooting

If the backend reports that port 5001 is already in use, stop the old backend process and start it again:

```bash
lsof -ti:5001 | xargs kill -9
npm run dev:server
```

If PostgreSQL connection fails, confirm `DATABASE_URL` in `server/.env` points to an existing database and that `server/sql/schema.sql` has been applied.

## MCP Server

ParkinTrack AI includes a local MCP server in `mcp-server/` so healthcare agents can query Parkinson's medication, symptom, and movement tracking context.

Start the backend first:

```bash
npm run dev:server
```

Then start the MCP server:

```bash
npm run mcp
```

Optional API base URL:

```bash
PARKINTRACK_API_BASE_URL=http://localhost:5001 npm run mcp
```

MCP tools:

- `get_patient_context`
- `get_medication_adherence_summary`
- `get_symptom_trend_summary`
- `get_movement_test_summary`
- `generate_clinician_handoff_summary`

Each tool accepts optional SMART/FHIR-ready context fields:

- `fhirServerUrl`
- `fhirToken`
- `patientId`

If these fields are missing or incomplete, tools use synthetic seeded demo patient data. The server never echoes `fhirToken` in tool output. The tools call the existing backend APIs and return trend summaries only.

### Prompt Opinion Marketplace Integration

1. Start MongoDB and the ParkinTrack backend.
2. Start the MCP server:

```bash
PARKINTRACK_API_BASE_URL=http://localhost:5001 npm run mcp
```

3. In Prompt Opinion, add ParkinTrack AI as a local stdio MCP server using:

```bash
npm run mcp
```

4. Ask the Prompt Opinion Agent:

```txt
Create a Parkinson's weekly clinician handoff for the demo patient using ParkinTrack MCP tools.
```

5. Expected agent workflow:

- `get_patient_context`
- `get_medication_adherence_summary`
- `get_symptom_trend_summary`
- `get_movement_test_summary`
- `generate_clinician_handoff_summary`

Sample MCP tool call:

```json
{
  "name": "get_movement_test_summary",
  "arguments": {
    "patientId": "demo",
    "fhirServerUrl": "https://example.fhir.server",
    "fhirToken": "not-echoed",
    "limit": 3
  }
}
```

Sample FHIR-style Observation output:

```json
{
  "resourceType": "Observation",
  "status": "final",
  "code": {
    "text": "ParkinTrack AI movement test score"
  },
  "subject": {
    "reference": "Patient/demo"
  },
  "effectiveDateTime": "2026-05-11T14:30:00.000Z",
  "valueQuantity": {
    "value": 72,
    "unit": "score",
    "code": "0-100"
  },
  "interpretation": [
    {
      "text": "Moderate"
    }
  ],
  "component": [
    {
      "code": {
        "text": "Result confidence"
      },
      "valueString": "High"
    }
  ]
}
```

### Agents Assemble / Prompt Opinion Fit

- **MCP Superpower:** ParkinTrack AI exposes patient-context tools over MCP so healthcare agents can retrieve medication adherence, symptom trends, movement-test summaries, and clinician handoff context without scraping the UI.
- **FHIR-style context:** Movement test results include Observation-like JSON with `resourceType`, `status`, `code`, `subject`, `effectiveDateTime`, `valueQuantity`, `interpretation`, and `component` fields.
- **SHARP-context ready:** Tools accept `fhirServerUrl`, `fhirToken`, and `patientId`, enabling future SMART/FHIR launch context while keeping the local hackathon demo synthetic and safe.
- **A2A agents in Prompt Opinion:** Agents in an A2A workflow can invoke these MCP tools inside Prompt Opinion to gather context, then hand off trend summaries to clinician-support, caregiver-support, or report-generation agents.
- **Clinician impact:** The weekly report and Agent Demo page show adherence, skipped/delayed doses, symptom severity, movement score trends, medication-response tracking prompts, and visit-ready discussion points.
- **Auditability:** The Agent Demo page includes an Agent Audit Trail showing tool called, data used, output generated, and safety guardrail applied.

Safety behavior:

- Outputs clearly state they are not a diagnosis.
- Outputs summarize trends only.
- Outputs include: "This is not a diagnosis. Review with a licensed clinician."
- Outputs do not recommend dosage changes.

## Agent Demo Page

The frontend includes an `Agent Demo` page at:

```txt
http://localhost:5173/agent-demo
```

It shows:

- Prompt Opinion Agent workflow
- MCP tool cards with inputs, outputs, and safety notes
- Synthetic Data Only badge
- FHIR-style movement Observation example
- Agent Audit Trail
- Clinician handoff preview with medication adherence, skipped/delayed dose patterns, symptom severity trend, movement score trend, medication-response insight, discussion points, and safety disclaimer

## MVP Demo Flow

1. Open the dashboard.
2. Review today's medication schedule.
3. Add a medication or mark a scheduled dose as taken, delayed, or skipped.
4. Log a symptom with severity and motor state.
5. View the combined timeline.
6. Generate the weekly report and review AI-style pattern summaries.

## Safety Positioning

ParkinTrack AI provides tracking, summaries, and discussion prompts only. Medication decisions should always be made with a licensed clinician.
