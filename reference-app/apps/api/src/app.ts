import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { ApiError } from "@app/contracts";
import { pingDatabase, type Database } from "@app/database";
import { registerContactRoutes } from "./routes/contacts.js";
import { registerHealthRoutes } from "./routes/health.js";

export interface AppOptions {
  /** Database client. Injected so tests can pass one connected to the test database. */
  db: Database;
  logger?: FastifyServerOptions["logger"];
}

/**
 * Builds the Fastify app without starting a server.
 * Keeping this separate from `server.ts` lets tests call `app.inject()`
 * without opening a real network port.
 */
export function buildApp({ db, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger });

  registerHealthRoutes(app, db);
  registerContactRoutes(app, db);

  app.setNotFoundHandler((request, reply) => {
    const body: ApiError = {
      error: { code: "NOT_FOUND", message: `Route ${request.method} ${request.url} not found` },
    };
    return reply.code(404).send(body);
  });

  app.setErrorHandler(async (error, request, reply) => {
    // Errors Fastify raises before our handler runs: malformed JSON, empty JSON body,
    // unsupported content type... All are client mistakes → 400, like the Express API.
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      const body: ApiError = {
        error: { code: "VALIDATION_ERROR", message: "Request body must be a valid JSON object" },
      };
      return reply.code(400).send(body);
    }

    // Unexpected error. If the database is down, say so (503); otherwise it's a bug (500).
    request.log.error({ err: error }, "unhandled error");
    const databaseUp = await pingDatabase(db);
    const body: ApiError = databaseUp
      ? { error: { code: "INTERNAL_ERROR", message: "Something went wrong" } }
      : { error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available. Try again shortly." } };
    return reply.code(databaseUp ? 500 : 503).send(body);
  });

  return app;
}
