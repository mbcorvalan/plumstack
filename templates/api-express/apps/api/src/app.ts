import express, { type ErrorRequestHandler, type Express, type Request, type Response } from "express";
import { pinoHttp } from "pino-http";
import {
  BODY_LIMIT_BYTES,
  clientKeyOf,
  createRequestGuard,
  handleHealth,
  handleInvalidBody,
  handleNotFound,
  handleUnexpectedError,
  isJsonContentType,
  isStreamResult,
  openApiRoute,
  queryString,
  REQUEST_ID_HEADER,
  requestIdFrom,
  STREAM_HEADERS,
  type HttpResult,
  type Route,
} from "@app/api-core";
import type { Database } from "@app/database";
import { featureRoutes } from "./features.js";

export interface AppOptions {
  /** Database client. Injected so tests can pass one connected to the test database. */
  db: Database;
  /** Request and error logs (pino, JSON on stdout). server.ts turns them on; tests leave them off. */
  logger?: boolean;
  /** Routes besides /api/health (default: the ones registered in features.ts). */
  routes?: Route[];
  /** Requests per minute per client; 0 (the default here) turns it off. server.ts passes RATE_LIMIT_PER_MINUTE. */
  rateLimitPerMinute?: number;
  /** When set, requests must carry Authorization: Bearer <token> (API_INTERNAL_TOKEN). */
  internalToken?: string;
}

/**
 * Express adapter: wires HTTP routes to the shared handlers in @app/api-core.
 * All behavior (validation, status codes, bodies) lives in api-core, so this
 * file and the Fastify one stay thin and identical in behavior.
 */
export function buildApp({ db, logger = false, routes = featureRoutes, rateLimitPerMinute = 0, internalToken }: AppOptions): Express {
  const app = express();

  // Match Fastify's routing: "/API/health" and "/api/health/" are different routes.
  app.set("case sensitive routing", true);
  app.set("strict routing", true);
  app.disable("x-powered-by"); // don't advertise the framework

  // One log line per request, in the same JSON format as the Fastify API (pino): the id
  // (reqId), method, URL, client address, status and time. Headers are never logged, so
  // tokens and passwords stay out of the logs. The id is also sent back in x-request-id.
  app.use(
    pinoHttp({
      enabled: logger,
      genReqId: (req, res) => {
        const id = requestIdFrom(req.headers[REQUEST_ID_HEADER]);
        res.setHeader(REQUEST_ID_HEADER, id);
        return id;
      },
      // Top-level "reqId" on every line (request and error logs), as Fastify writes it.
      customProps: (req) => ({ reqId: req.id }),
      serializers: {
        req: (req: { method: string; url: string; remoteAddress?: string }) => ({
          method: req.method,
          url: req.url,
          remoteAddress: req.remoteAddress,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  const send = <T>(res: Response, result: HttpResult<T>) => {
    res.status(result.status).set(result.headers ?? {});
    return result.body === null ? res.end() : res.json(result.body);
  };
  const rawBodyOf = (body: unknown) => (typeof body === "string" ? body : undefined);
  const forwardedFor = (req: Request) => [req.headers["x-forwarded-for"] ?? []].flat().join(",") || undefined;
  const clientKey = (req: Request) => clientKeyOf(forwardedFor(req), req.socket.remoteAddress);

  // Rate limit and API token, before any route or body parsing (see api-core guard.ts).
  const guard = createRequestGuard({ rateLimitPerMinute, internalToken });
  app.use((req, res, next) => {
    const blocked = guard({
      url: req.originalUrl,
      authorization: req.headers.authorization,
      forwardedFor: forwardedFor(req),
      remoteAddress: req.socket.remoteAddress,
    });
    if (blocked) send(res, blocked);
    else next();
  });

  // Hand JSON bodies to api-core as raw text; bodies of any other type are ignored.
  app.use(
    express.text({
      type: (request) => isJsonContentType(request.headers["content-type"]),
      limit: BODY_LIMIT_BYTES,
    }),
  );

  // Express 5 forwards rejected promises from async handlers to the error handler below.
  app.get("/api/health", async (_req, res) => {
    send(res, await handleHealth(db));
  });

  // The feature routes, plus GET /api/openapi.json describing them (see api-core openapi.ts).
  for (const route of [...routes, openApiRoute(routes)]) {
    const register = { GET: app.get, POST: app.post, PATCH: app.patch, DELETE: app.delete }[route.method].bind(app);
    register(route.path, async (req, res) => {
      // Closing early (client gone) aborts the route's work, e.g. a Claude call.
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      const result = await route.handle(db, {
        params: req.params as Record<string, string>,
        query: queryString(req.originalUrl),
        rawBody: rawBodyOf(req.body),
        signal: controller.signal,
        clientKey: clientKey(req),
      });
      if (!isStreamResult(result)) {
        send(res, result);
        return;
      }
      res.status(result.status).set({ ...STREAM_HEADERS, "content-type": result.contentType });
      res.flushHeaders();
      for await (const chunk of result.stream) {
        if (res.destroyed) break;
        res.write(chunk);
      }
      res.end();
    });
  }

  // No route matched.
  app.use((req, res) => {
    send(res, handleNotFound(req.method, req.originalUrl));
  });

  const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
    // Client errors raised by the body parser (e.g. body too large) → 400, as in Fastify.
    const status = (error as { status?: number }).status;
    if (status !== undefined && status >= 400 && status < 500) {
      send(res, handleInvalidBody());
      return;
    }
    req.log.error({ err: error }, "unhandled error");
    handleUnexpectedError(db)
      .then((result) => send(res, result))
      .catch(next);
  };
  app.use(errorHandler);

  return app;
}
