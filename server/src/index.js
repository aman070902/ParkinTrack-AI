import dotenv from "dotenv";
import { createServer } from "./server.js";
import { connectDatabase } from "./config/db.js";

console.log("[startup] Loading environment variables with dotenv");
dotenv.config();
console.log("[startup] dotenv loaded");

const port = process.env.PORT || 5001;
console.log(`[startup] PostgreSQL config present: ${Boolean(process.env.DATABASE_URL || process.env.PGDATABASE)}`);
console.log(`[startup] Trying to listen on PORT ${port}`);

async function main() {
  await connectDatabase();

  console.log("[startup] Creating Express app");
  const app = createServer();

  const server = app.listen(port, () => {
    console.log(`[startup] Server running on port ${port}`);
    console.log(`[startup] Server listening successfully on http://localhost:${port}`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`[startup] Port ${port} is already in use. Stop the old backend process or set a different PORT.`);
      process.exitCode = 1;
      return;
    }

    console.error("[startup] Server failed to start");
    console.error(`[startup] ${error.message}`);
    process.exitCode = 1;
  });
}

main().catch((error) => {
  console.error("[startup] Backend startup failed");
  console.error(`[startup] ${error.message}`);
  process.exit(1);
});
