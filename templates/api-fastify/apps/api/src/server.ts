import { createDatabase } from "@app/database";
import { buildApp } from "./app.js";
import { loadConfig } from "@app/api-core";

const config = loadConfig();
const db = createDatabase(config.DATABASE_URL);
const app = buildApp({
  db,
  logger: true,
  rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE,
  internalToken: config.API_INTERNAL_TOKEN,
});

// Release database connections when the server closes.
app.addHook("onClose", async () => {
  await db.$disconnect();
});

try {
  await app.listen({ port: config.API_PORT, host: config.API_HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

// Close connections cleanly on Ctrl+C or when the process manager stops us.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
