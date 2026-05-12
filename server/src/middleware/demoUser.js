import jwt from "jsonwebtoken";
import { findPatientById, getDemoPatient } from "../db/patientQueries.js";

export async function getDemoUser() {
  return getDemoPatient();
}

export async function attachDemoUser(req, _res, next) {
  const token = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice("Bearer ".length)
    : null;

  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "parkintrack-local-dev-secret");
      const patient = await findPatientById(decoded.patientId);

      if (patient) {
        req.user = patient;
        req.authenticatedPatient = true;
        return next();
      }
    } catch {
      // Fall back to the demo patient for non-authenticated demo routes.
    }
  }

  req.user = await getDemoUser();
  req.authenticatedPatient = false;
  next();
}
