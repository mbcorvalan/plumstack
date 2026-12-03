import { Readable } from "node:stream";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import {
  BODY_LIMIT_BYTES,
  clientKeyOf,
  createRequestGuard,
  handleCreateContact,
  handleDeleteContact,
  handleHealth,
  handleInvalidBody,
  handleListContacts,
  handleNotFound,
  handleUnexpectedError,
  handleUpdateContact,
  isStreamResult,
  queryString,
  STREAM_HEADERS,
  type HttpResult,
  type Route,
} from "@app/api-core";
import type { Database } from "@app/database";
import { featureRoutes } from "./features.js";

export interface AppOptions {
  /** Database client. Injected so tests can pass one connected to the test database. */
  db: Database;
  logger?: FastifyServerOptions["logger"];
  /** Routes of optional features (default: the ones registered in features.ts). */
  routes?: Route[];
  /** Requests per minute per client; 0 (the default here) turns it off. server.ts passes RATE_LIMIT_PER_MINUTE. */
  rateLimitPerMinute?: number;
  /** When set, requests must carry Authorization: Bearer <token> (API_INTERNAL_TOKEN). */
  internalToken?: string;
}

/**
 * Fastify adapter: wires HTTP routes to the shared handlers in @app/api-core.
 * All behavior (validation, status codes, bodies) lives in api-core, so this
 * file and the Express one stay thin and identical in behavior.
 */
export function buildApp({
  db,
  logger = false,
  routes = featureRoutes,
  rateLimitPerMinute = 0,
  internalToken,
}: AppOptions): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: BODY_LIMIT_BYTES });

  // Hand JSON bodies to api-core as raw text; ignore bodies of any other type.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
    done(null, body);
  });
  app.addContentTypeParser("*", { parseAs: "string" }, (_request, _body, done) => {
    done(null, undefined);
  });

  const send = <T>(reply: FastifyReply, result: HttpResult<T>) => {
    reply.code(result.status).headers(result.headers ?? {});
    return result.body === null ? reply.send() : reply.send(result.body);
  };
  const rawBodyOf = (body: unknown) => (typeof body === "string" ? body : undefined);
  const forwardedFor = (request: FastifyRequest) => [request.headers["x-forwarded-for"] ?? []].flat().join(",") || undefined;
  const clientKey = (request: FastifyRequest) => clientKeyOf(forwardedFor(request), request.socket.remoteAddress);

  // Rate limit and API token, before any route (see api-core guard.ts).
  const guard = createRequestGuard({ rateLimitPerMinute, internalToken });
  app.addHook("onRequest", async (request, reply) => {
    const blocked = guard({
      url: request.url,
      authorization: request.headers.authorization,
      forwardedFor: forwardedFor(request),
      remoteAddress: request.socket.remoteAddress,
    });
    if (blocked) return send(reply, blocked);
  });

  app.get("/api/health", async (_request, reply) => send(reply, await handleHealth(db)));

  app.get("/api/contacts", async (request, reply) =>
    send(reply, await handleListContacts(db, queryString(request.url))),
  );

  app.post("/api/contacts", async (request, reply) =>
    send(reply, await handleCreateContact(db, rawBodyOf(request.body))),
  );

  // Fastify matches "/api/contacts/" with an empty :id, Express doesn't match it at all.
  // Treat it as an unknown route, as Express does.
  const routeNotFound = (request: FastifyRequest, reply: FastifyReply) =>
    send(reply, handleNotFound(request.method, request.url));

  app.patch<{ Params: { id: string } }>("/api/contacts/:id", async (request, reply) =>
    request.params.id === ""
      ? routeNotFound(request, reply)
      : send(reply, await handleUpdateContact(db, request.params.id, rawBodyOf(request.body))),
  );

  app.delete<{ Params: { id: string } }>("/api/contacts/:id", async (request, reply) =>
    request.params.id === ""
      ? routeNotFound(request, reply)
      : send(reply, await handleDeleteContact(db, request.params.id)),
  );

  for (const route of routes) {
    app.route({
      method: route.method,
      url: route.path,
      handler: async (request, reply) => {
        // Closing early (client gone) aborts the route's work, e.g. a Claude call.
        const controller = new AbortController();
        reply.raw.on("close", () => controller.abort());
        const result = await route.handle(db, {
          params: request.params as Record<string, string>,
          query: queryString(request.url),
          rawBody: rawBodyOf(request.body),
          signal: controller.signal,
          clientKey: clientKey(request),
        });
        if (!isStreamResult(result)) return send(reply, result);
        return reply
          .code(result.status)
          .headers({ ...STREAM_HEADERS, "content-type": result.contentType })
          .send(Readable.from(result.stream));
      },
    });
  }

  app.setNotFoundHandler(routeNotFound);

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
