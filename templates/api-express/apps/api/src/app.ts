import express, { type ErrorRequestHandler, type Express, type Response } from "express";
import {
  BODY_LIMIT_BYTES,
  handleCreateContact,
  handleDeleteContact,
  handleHealth,
  handleInvalidBody,
  handleListContacts,
  handleNotFound,
  handleUnexpectedError,
  handleUpdateContact,
  isJsonContentType,
  queryString,
  type HttpResult,
} from "@app/api-core";
import type { Database } from "@app/database";

export interface AppOptions {
  /** Database client. Injected so tests can pass one connected to the test database. */
  db: Database;
}

/**
 * Express adapter: wires HTTP routes to the shared handlers in @app/api-core.
 * All behavior (validation, status codes, bodies) lives in api-core, so this
 * file and the Fastify one stay thin and identical in behavior.
 */
export function buildApp({ db }: AppOptions): Express {
  const app = express();

  // Match Fastify's routing: "/API/health" and "/api/health/" are different routes.
  app.set("case sensitive routing", true);
  app.set("strict routing", true);
  app.disable("x-powered-by"); // don't advertise the framework

  // Hand JSON bodies to api-core as raw text; bodies of any other type are ignored.
  app.use(
    express.text({
      type: (request) => isJsonContentType(request.headers["content-type"]),
      limit: BODY_LIMIT_BYTES,
    }),
  );

  const send = <T>(res: Response, result: HttpResult<T>) =>
    result.body === null ? res.status(result.status).end() : res.status(result.status).json(result.body);
  const rawBodyOf = (body: unknown) => (typeof body === "string" ? body : undefined);

  // Express 5 forwards rejected promises from async handlers to the error handler below.
  app.get("/api/health", async (_req, res) => {
    send(res, await handleHealth(db));
  });

  app.get("/api/contacts", async (req, res) => {
    send(res, await handleListContacts(db, queryString(req.originalUrl)));
  });

  app.post("/api/contacts", async (req, res) => {
    send(res, await handleCreateContact(db, rawBodyOf(req.body)));
  });

  app.patch("/api/contacts/:id", async (req, res) => {
    send(res, await handleUpdateContact(db, req.params.id, rawBodyOf(req.body)));
  });

  app.delete("/api/contacts/:id", async (req, res) => {
    send(res, await handleDeleteContact(db, req.params.id));
  });

  // No route matched.
  app.use((req, res) => {
    send(res, handleNotFound(req.method, req.originalUrl));
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    // Client errors raised by the body parser (e.g. body too large) → 400, as in Fastify.
    const status = (error as { status?: number }).status;
    if (status !== undefined && status >= 400 && status < 500) {
      send(res, handleInvalidBody());
      return;
    }
    console.error("unhandled error", error);
    handleUnexpectedError(db)
      .then((result) => send(res, result))
      .catch(next);
  };
  app.use(errorHandler);

  return app;
}
