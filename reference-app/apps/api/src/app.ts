import Fastify, { type FastifyInstance, type FastifyReply, type FastifyServerOptions } from "fastify";
import {
  BODY_LIMIT_BYTES,
  handleCreateContact,
  handleHealth,
  handleInvalidBody,
  handleListContacts,
  handleNotFound,
  handleUnexpectedError,
  type HttpResult,
} from "@app/api-core";
import type { Database } from "@app/database";

export interface AppOptions {
  /** Database client. Injected so tests can pass one connected to the test database. */
  db: Database;
  logger?: FastifyServerOptions["logger"];
}

/**
 * Fastify adapter: wires HTTP routes to the shared handlers in @app/api-core.
 * All behavior (validation, status codes, bodies) lives in api-core, so this
 * file and the Express one stay thin and identical in behavior.
 */
export function buildApp({ db, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: BODY_LIMIT_BYTES });

  // Hand JSON bodies to api-core as raw text; ignore bodies of any other type.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
    done(null, body);
  });
  app.addContentTypeParser("*", { parseAs: "string" }, (_request, _body, done) => {
    done(null, undefined);
  });

  const send = <T>(reply: FastifyReply, result: HttpResult<T>) => reply.code(result.status).send(result.body);

  app.get("/api/health", async (_request, reply) => send(reply, await handleHealth(db)));

  app.get("/api/contacts", async (_request, reply) => send(reply, await handleListContacts(db)));

  app.post("/api/contacts", async (request, reply) => {
    const rawBody = typeof request.body === "string" ? request.body : undefined;
    return send(reply, await handleCreateContact(db, rawBody));
  });

  app.setNotFoundHandler((request, reply) => send(reply, handleNotFound(request.method, request.url)));

  app.setErrorHandler(async (error, request, reply) => {
    // Client errors raised by Fastify itself (e.g. body too large) → 400, as in Express.
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
      return send(reply, handleInvalidBody());
    }
    request.log.error({ err: error }, "unhandled error");
    return send(reply, await handleUnexpectedError(db));
  });

  return app;
}
