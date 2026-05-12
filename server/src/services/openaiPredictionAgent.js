import OpenAI from "openai";
import { summarizePatientContextForLLM } from "./predictionContextSummary.js";

const DEFAULT_MODEL = "gpt-4o-mini";

const SYSTEM_MESSAGE = `You are a healthcare AI prediction agent for a Parkinson's symptom monitoring application.

Your role is monitoring support only. This is not a diagnosis. Do not state that a worsening episode is guaranteed or certain. Use the term "worsening episode," not "attack."

Analyze structured patient context (baseline, adherence, symptom trends, movement, sleep, historical patterns, prior outcomes) and produce a short-term worsening episode risk forecast for care coordination.

Do not recommend medication dosage changes. Do not tell the patient to start, stop, or change any medication. Recommend clinician or caregiver follow-up when appropriate.

Output must be valid JSON only, with no markdown or extra text.`;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function riskLevelFor(riskPercentage) {
  if (riskPercentage < 40) return "low";
  if (riskPercentage < 70) return "moderate";
  return "high";
}

function defaultWindowHours(riskLevel) {
  if (riskLevel === "high") {
    return { startsInHours: 4, durationHours: 3 };
  }
  if (riskLevel === "moderate") {
    return { startsInHours: 8, durationHours: 4 };
  }
  return { startsInHours: 18, durationHours: 4 };
}

/**
 * Validates OpenAI JSON and only repairs/clamps values that are invalid or out of range.
 * Preserves valid LLM windows and numeric choices whenever possible.
 */
export function normalizeOpenAIPrediction(raw, now = new Date()) {
  if (!raw || typeof raw !== "object") {
    throw new Error("OpenAI prediction payload is not an object");
  }

  const rp = Number(raw.risk_percentage);
  if (!Number.isFinite(rp)) {
    throw new Error("Invalid or missing risk_percentage");
  }
  const riskPercentage = Math.round(clamp(rp, 5, 95));

  let riskLevel = String(raw.risk_level || "").toLowerCase();
  if (!["low", "moderate", "high"].includes(riskLevel)) {
    riskLevel = riskLevelFor(riskPercentage);
  }

  const es = Number(raw.expected_severity);
  let expectedSeverity = Number.isFinite(es) ? Math.round(es) : Math.round(clamp(riskPercentage / 12, 1, 10));
  expectedSeverity = Math.round(clamp(expectedSeverity, 1, 10));

  const cf = Number(raw.confidence);
  let confidence = Number.isFinite(cf) ? cf : 0.65;
  confidence = clamp(confidence, 0.5, 0.9);

  const { durationHours } = defaultWindowHours(riskLevel);
  const nowMs = now.getTime();

  let windowStart = new Date(raw.prediction_window_start);
  let windowEnd = new Date(raw.prediction_window_end);
  const llmWindowsValid =
    !Number.isNaN(windowStart.getTime()) &&
    !Number.isNaN(windowEnd.getTime()) &&
    windowStart.getTime() > nowMs &&
    windowEnd.getTime() > windowStart.getTime();

  let hoursUntilWindow;

  if (llmWindowsValid) {
    hoursUntilWindow = Math.max(
      1,
      Math.round((windowStart.getTime() - nowMs) / (60 * 60 * 1000))
    );
    if (windowEnd.getTime() <= windowStart.getTime()) {
      windowEnd = new Date(windowStart.getTime() + durationHours * 60 * 60 * 1000);
    }
  } else {
    const hRaw = Number(raw.hours_until_window);
    const fallbackStarts = defaultWindowHours(riskLevel).startsInHours;
    hoursUntilWindow = Number.isFinite(hRaw) && hRaw > 0 ? Math.round(hRaw) : fallbackStarts;
    hoursUntilWindow = Math.round(clamp(hoursUntilWindow, 1, 168));
    windowStart = new Date(now.getTime() + hoursUntilWindow * 60 * 60 * 1000);
    windowEnd = new Date(windowStart.getTime() + durationHours * 60 * 60 * 1000);
  }

  const reason =
    typeof raw.reason === "string" && raw.reason.trim()
      ? raw.reason.trim()
      : "Structured monitoring data suggest a possible worsening risk window; this is not a diagnosis.";

  let actions = raw.recommended_actions;
  if (!Array.isArray(actions)) {
    actions = [];
  }
  actions = actions
    .map((a) => (typeof a === "string" ? a.trim() : ""))
    .filter(Boolean)
    .slice(0, 10);

  if (actions.length === 0) {
    actions = [
      "Confirm the next scheduled medication dose with your existing care plan.",
      "Complete a symptom check in the next 30–60 minutes.",
      "Ask a caregiver to check in before the predicted risk window.",
      "Avoid physically demanding tasks during the predicted window if you feel off.",
      "Contact a clinician if symptoms worsen or do not improve."
    ];
  }

  return {
    risk_percentage: riskPercentage,
    risk_level: riskLevel,
    expected_severity: expectedSeverity,
    confidence,
    hours_until_window: hoursUntilWindow,
    prediction_window_start: windowStart.toISOString(),
    prediction_window_end: windowEnd.toISOString(),
    reason,
    recommended_actions: actions
  };
}

/**
 * Runs OpenAI prediction. Returns normalized prediction object.
 * Returns null if OPENAI_API_KEY is missing (caller should use mock).
 * Throws on API or parse errors (caller may fallback to mock).
 */
export async function runOpenAIPredictionAgent(context, precomputedSummary) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  const summary = precomputedSummary || summarizePatientContextForLLM(context);
  const serverTimeIso = new Date().toISOString();

  const userContent = `Server reference time (ISO): ${serverTimeIso}

Return a single JSON object with exactly these keys (no markdown, no prose outside JSON):
{
  "risk_percentage": number,
  "risk_level": "low" | "moderate" | "high",
  "expected_severity": number,
  "confidence": number,
  "hours_until_window": number,
  "prediction_window_start": string,
  "prediction_window_end": string,
  "reason": string,
  "recommended_actions": string[]
}

Rules:
- risk_percentage: integer between 5 and 95.
- expected_severity: integer between 1 and 10.
- confidence: number between 0.5 and 0.9.
- prediction_window_start and prediction_window_end: valid ISO-8601 timestamps; end must be after start; both should be in the future relative to the server reference time when possible.
- If risk_level is high, hours_until_window is typically 3–6 and the window duration often about 3–5 hours.
- If risk_level is moderate, hours_until_window is typically 6–12 with a window duration often about 3–6 hours.
- If risk_level is low, hours_until_window is typically 12–24 with a window duration often about 2–5 hours.
- recommended_actions: 4–6 concise strings focused on monitoring, symptom checks, rest pacing, hydration, caregiver check-ins, and contacting a clinician if symptoms worsen. Never advise changing medication doses or stopping/starting medications.
- Frame as a possible worsening episode risk forecast, not certainty.`;

  const client = new OpenAI({ apiKey });

  const completion = await client.chat.completions.create({
    model,
    response_format: { type: "json_object" },
    temperature: 0.25,
    messages: [
      { role: "system", content: SYSTEM_MESSAGE },
      {
        role: "user",
        content: `${userContent}\n\nStructured patient context (JSON):\n${JSON.stringify(summary)}`
      }
    ]
  });

  const text = completion.choices[0]?.message?.content;
  if (!text || typeof text !== "string") {
    throw new Error("Empty OpenAI response body");
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`OpenAI JSON parse failed: ${error.message}`);
  }

  return normalizeOpenAIPrediction(parsed);
}
