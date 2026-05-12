import { query } from "../config/db.js";

export function patientResponse(patient) {
  return {
    id: patient.id,
    name: patient.name,
    email: patient.email,
    age: patient.age,
    severity_stage: patient.severity_stage,
    diagnosis_year: patient.diagnosis_year,
    medications: patient.medications || [],
    main_symptoms: patient.main_symptoms || [],
    created_at: patient.created_at
  };
}

export async function findPatientByEmail(email) {
  const result = await query("SELECT * FROM patients WHERE email = $1", [email.toLowerCase()]);
  return result.rows[0] || null;
}

export async function findPatientById(id) {
  const result = await query("SELECT * FROM patients WHERE id = $1", [id]);
  return result.rows[0] || null;
}

export async function createPatient(payload) {
  const result = await query(
    `INSERT INTO patients (
      name,
      email,
      password_hash,
      age,
      severity_stage,
      diagnosis_year,
      medications,
      main_symptoms
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
    RETURNING *`,
    [
      payload.name,
      payload.email.toLowerCase(),
      payload.password_hash,
      payload.age,
      payload.severity_stage,
      payload.diagnosis_year,
      JSON.stringify(payload.medications || []),
      JSON.stringify(payload.main_symptoms || [])
    ]
  );
  return result.rows[0];
}

export async function getDemoPatient() {
  let patient = await findPatientByEmail("demo@parkintrack.ai");

  if (!patient) {
    const passwordHash = "$2b$12$mtfV6yXcB/zzflWCD6mCOOjl241lpt70wOoEQhyF2mccnZfOc0spm";
    patient = await createPatient({
      name: "Demo Patient",
      email: "demo@parkintrack.ai",
      password_hash: passwordHash,
      age: 68,
      severity_stage: 2,
      diagnosis_year: 2021,
      medications: ["Levodopa / Carbidopa"],
      main_symptoms: ["Tremor", "Stiffness"]
    });
  }

  return patient;
}
