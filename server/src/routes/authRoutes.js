import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Router } from "express";
import { z } from "zod";
import { createPatient, findPatientByEmail, patientResponse } from "../db/patientQueries.js";

const router = Router();

const medicationOptions = [
  "Levodopa / Carbidopa",
  "Dopamine agonists",
  "MAO-B inhibitors",
  "COMT inhibitors",
  "Amantadine",
  "Anticholinergics",
  "Duopa",
  "Apomorphine",
  "Safinamide",
  "Other"
];

const symptomOptions = [
  "Tremor",
  "Stiffness",
  "Slow movement",
  "Balance issues",
  "Sleep issues",
  "Freezing of gait",
  "Speech changes"
];

const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  age: z.coerce.number().int().positive("Age is required"),
  severity_stage: z.coerce.number().int().min(1).max(5),
  diagnosis_year: z.coerce.number().int().min(1900).max(new Date().getFullYear()),
  medications: z.array(z.enum(medicationOptions)).min(1, "Select at least one medication"),
  main_symptoms: z.array(z.enum(symptomOptions)).min(1, "Select at least one symptom")
});

const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required")
});

function signToken(patient) {
  return jwt.sign(
    {
      patientId: patient.id,
      email: patient.email
    },
    process.env.JWT_SECRET || "parkintrack-local-dev-secret",
    { expiresIn: "7d" }
  );
}

router.post("/register", async (req, res) => {
  const payload = registerSchema.parse(req.body);
  const email = payload.email.toLowerCase();
  const existingPatient = await findPatientByEmail(email);

  if (existingPatient) {
    return res.status(409).json({ message: "A patient with that email already exists" });
  }

  const passwordHash = await bcrypt.hash(payload.password, 12);
  const patient = await createPatient({
    name: payload.name,
    email,
    password_hash: passwordHash,
    age: payload.age,
    severity_stage: payload.severity_stage,
    diagnosis_year: payload.diagnosis_year,
    medications: payload.medications,
    main_symptoms: payload.main_symptoms
  });

  res.status(201).json({ patient: patientResponse(patient) });
});

router.post("/login", async (req, res) => {
  const payload = loginSchema.parse(req.body);
  const patient = await findPatientByEmail(payload.email);

  if (!patient) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  const passwordMatches = await bcrypt.compare(payload.password, patient.password_hash);

  if (!passwordMatches) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  res.json({
    token: signToken(patient),
    patient: patientResponse(patient)
  });
});

export default router;
