import { loadConfig } from "@app/api-core";
import { createDatabase } from "@app/database";
import { pino } from "pino";
import { buildApp } from "./app.js";

const config = loadConfig();
// Startup and shutdown messages, in the same JSON format as the request logs.
const logger = pino();
const db = createDatabase(config.DATABASE_URL);
const app = buildApp({
  db,
  logger: true,
  rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE,
  internalToken: config.API_INTERNAL_TOKEN,
});

const server = app.listen(config.API_PORT, config.API_HOST, (error?: Error) => {
  if (error) {
    logger.error(error);
    process.exit(1);
  }
  logger.info(`API (Express) listening at http://${config.API_HOST}:${config.API_PORT}`);
});

// Stop accepting connections, release database connections, then exit.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => {
      void db.$disconnect().then(() => process.exit(0));
    });
  });
}
