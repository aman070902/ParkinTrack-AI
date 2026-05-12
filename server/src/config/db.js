import dotenv from "dotenv";
import pg from "pg";

dotenv.config();

const { Pool } = pg;

const poolConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL
    }
  : {
      host: process.env.PGHOST,
      port: process.env.PGPORT ? Number(process.env.PGPORT) : 5432,
      database: process.env.PGDATABASE,
      user: process.env.PGUSER,
      password: process.env.PGPASSWORD
    };

export const pool = new Pool(poolConfig);

export async function query(text, params = []) {
  const result = await pool.query(text, params);
  return result;
}

export async function connectDatabase() {
  if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
    throw new Error("DATABASE_URL or PGDATABASE is required");
  }

  console.log("[startup] Starting PostgreSQL connection");

  try {
    await pool.query("SELECT 1");
    console.log("[startup] PostgreSQL connected");
  } catch (error) {
    console.error("[startup] PostgreSQL connection failed");
    console.error(`[startup] ${error.message}`);
    throw error;
  }
}
