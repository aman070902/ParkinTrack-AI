import { Router } from "express";
import { getDemoUser } from "../middleware/demoUser.js";
import { patientResponse } from "../db/patientQueries.js";

const router = Router();

router.get("/demo", async (_req, res) => {
  const user = await getDemoUser();
  res.json(patientResponse(user));
});

export default router;
