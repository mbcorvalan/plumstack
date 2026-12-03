import { ApiError, HealthResponse } from "@app/contracts";
import { z } from "zod";
import type { Route } from "./routes.ts";

/**
 * What a route accepts and returns, for the API docs (`GET /api/openapi.json`, shown at
 * /api-docs in the web app). Use the same Zod contracts the route validates with, so the
 * docs can't drift from the code.
 */
export interface RouteDocs {
  /** One line, e.g. "Create a task". */
  summary: string;
  /** Longer explanation, if the summary isn't enough. */
  description?: string;
  /** Groups routes on the docs page, e.g. "Tasks". */
  tag?: string;
  /** Path parameters (`:id`), as a Zod object. Without it they are documented as strings. */
  params?: z.ZodObject;
  /** Query string parameters, as a Zod object. */
  query?: z.ZodObject;
  /** JSON request body. */
  body?: z.ZodType;
  /** Responses by status code. */
  responses: Record<number, ResponseDocs>;
}

export interface ResponseDocs {
  description: string;
  /** Response body. Leave it out for errors (they use the standard ApiError body) and for 204. */
  schema?: z.ZodType;
  /** Defaults to application/json. Streams use e.g. "text/plain". */
  contentType?: string;
}

/** The OpenAPI 3.1 document: plain JSON, ready to send. */
export type OpenApiDocument = Record<string, unknown> & { openapi: string; paths: Record<string, Record<string, unknown>> };

export const OPENAPI_PATH = "/api/openapi.json";

const healthDocs: RouteDocs = {
  summary: "Check the API and the database",
  tag: "Health",
  responses: {
    200: { description: "The API and the database are up", schema: HealthResponse },
    503: { description: "The database is down", schema: HealthResponse },
  },
};

/** A Zod schema as JSON Schema (draft 2020-12, the dialect OpenAPI 3.1 uses). */
function jsonSchema(schema: z.ZodType, io: "input" | "output"): Record<string, unknown> {
  // `unrepresentable: "any"`: a transform or custom check becomes "any value" instead of throwing.
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" });
  return rest;
}

/** Path parameters or query parameters from a Zod object (or plain strings when there is none). */
function parameters(location: "path" | "query", names: string[], schema: z.ZodObject | undefined) {
  const json = schema ? jsonSchema(schema, "input") : undefined;
  const properties = (json?.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = new Set((json?.required ?? []) as string[]);
  const all = schema ? Object.keys(properties) : names;
  return all.map((name) => ({
    name,
    in: location,
    required: location === "path" || required.has(name),
    schema: properties[name] ?? { type: "string" },
  }));
}

function operation(route: Pick<Route, "method" | "path" | "docs">) {
  const docs = route.docs;
  const pathNames = [...route.path.matchAll(/:(\w+)/g)].map((match) => match[1]!);
  const responses = Object.fromEntries(
    Object.entries(docs?.responses ?? { 200: { description: "Success" } }).map(([status, response]) => {
      if (Number(status) >= 400 && !response.schema) {
        return [status, { $ref: `#/components/responses/Error${status}`, description: response.description }];
      }
      const content = response.schema
        ? { [response.contentType ?? "application/json"]: { schema: jsonSchema(response.schema, "output") } }
        : undefined;
      return [status, { description: response.description, ...(content && { content }) }];
    }),
  );

  return {
    summary: docs?.summary ?? `${route.method} ${route.path}`,
    ...(docs?.description && { description: docs.description }),
    tags: [docs?.tag ?? "Other"],
    parameters: [
      ...parameters("path", pathNames, docs?.params),
      ...(docs?.query ? parameters("query", [], docs.query) : []),
    ],
    ...(docs?.body && {
      requestBody: { required: true, content: { "application/json": { schema: jsonSchema(docs.body, "input") } } },
    }),
    responses,
  };
}

/**
 * Builds the OpenAPI document for /api/health plus `routes`. Every status a route
 * documents without a schema (4xx/5xx) points at the shared error body.
 */
export function openApiDocument(routes: Route[], info = { title: "__PROJECT_NAME__ API", version: "0.1.0" }): OpenApiDocument {
  const all = [{ method: "GET" as const, path: "/api/health", docs: healthDocs }, ...routes];
  const paths: OpenApiDocument["paths"] = {};
  const errorStatuses = new Set<string>(["401", "429", "500"]);

  for (const route of all) {
    const op = operation(route);
    for (const status of Object.keys(op.responses)) if (Number(status) >= 400) errorStatuses.add(status);
    // OpenAPI writes path parameters as {id}, Express and Fastify as :id.
    const path = route.path.replace(/:(\w+)/g, "{$1}");
    (paths[path] ??= {})[route.method.toLowerCase()] = op;
  }

  const errorBody = { "application/json": { schema: { $ref: "#/components/schemas/ApiError" } } };
  return {
    openapi: "3.1.0",
    info: {
      ...info,
      description:
        "Errors use one body: { error: { code, message, fields? } }. Besides the responses listed, any route can answer " +
        "401 (API_INTERNAL_TOKEN is set and the token is missing or wrong), 429 (rate limit; see Retry-After) and 500.",
    },
    paths,
    components: {
      schemas: { ApiError: jsonSchema(ApiError, "output") },
      responses: Object.fromEntries(
        [...errorStatuses].sort().map((status) => [`Error${status}`, { description: `Error ${status}`, content: errorBody }]),
      ),
    },
  };
}

/** `GET /api/openapi.json`: the document for the routes the API mounts. Built once. */
export function openApiRoute(routes: Route[]): Route {
  const document = openApiDocument(routes);
  return {
    method: "GET",
    path: OPENAPI_PATH,
    handle: async () => ({ status: 200, body: document }),
  };
}
