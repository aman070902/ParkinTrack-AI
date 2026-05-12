import axios from "axios";

export const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5001";

export const api = axios.create({
  baseURL: API_BASE_URL
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("authToken");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export async function registerPatient(payload) {
  const { data } = await api.post("/api/auth/register", payload);
  return data;
}

export async function loginPatient(payload) {
  const { data } = await api.post("/api/auth/login", payload);
  return data;
}

export async function getMedications() {
  const { data } = await api.get("/api/medications");
  return data;
}

export async function createMedication(payload) {
  const { data } = await api.post("/api/medications", payload);
  return data;
}

export async function getDoseLogs() {
  const { data } = await api.get("/api/doses");
  return data;
}

export async function getTodayDoses(patientId) {
  const { data } = await api.get(`/api/doses/today/${patientId}`);
  return data.doses || [];
}

export async function createDoseLog(payload) {
  const { data } = await api.post("/api/doses", payload);
  return data;
}

export async function markDoseTaken(payload) {
  const { data } = await api.post("/api/doses/mark-taken", payload);
  return data;
}

export async function getSymptomLogs() {
  const { data } = await api.get("/api/symptoms");
  return data;
}

export async function getPatientSymptomLogs(patientId) {
  const { data } = await api.get(`/api/symptoms/${patientId}`);
  return data;
}

export async function createSymptomLog(payload) {
  const { data } = await api.post("/api/symptoms", payload);
  return data;
}

export async function getLatestPrediction(patientId) {
  const { data } = await api.get(`/api/predictions/latest/${patientId}`);
  return data;
}

export async function generatePrediction(patientId) {
  const { data } = await api.post(`/api/predictions/generate/${patientId}`);
  return data;
}

export async function getPredictionAlerts(patientId) {
  const { data } = await api.get(`/api/predictions/alerts/${patientId}`);
  return data;
}

export async function acknowledgePredictionAlert(alertId) {
  const { data } = await api.patch(`/api/predictions/alerts/${alertId}/acknowledge`);
  return data;
}

export async function completePredictionAlertSymptomCheck(alertId, payload) {
  const { data } = await api.post(`/api/predictions/alerts/${alertId}/symptom-check`, payload);
  return data;
}

export async function submitPredictionOutcome(payload) {
  const { data } = await api.post("/api/predictions/outcome", payload);
  return data;
}

export async function getInsightSummary() {
  const { data } = await api.get("/api/insights/summary");
  return data;
}

export async function getWeeklyReport() {
  const { data } = await api.get("/api/reports/weekly");
  return data;
}

export async function getMovementTests() {
  const { data } = await api.get("/api/movement-tests");
  return data;
}

export async function createMovementTest(payload) {
  const { data } = await api.post("/api/movement-tests", payload);
  return data;
}
