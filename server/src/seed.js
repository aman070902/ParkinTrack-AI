import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectDatabase, pool } from "./config/db.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaPath = path.resolve(__dirname, "../sql/schema.sql");
const seedPath = path.resolve(__dirname, "../sql/seed.sql");

await connectDatabase();
await pool.query(await fs.readFile(schemaPath, "utf8"));
await pool.query(await fs.readFile(seedPath, "utf8"));
await pool.end();

console.log("PostgreSQL schema and seed data created");
