import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openApiDocument } from "./openapi.ts";
import type { Route } from "./routes.ts";

const handle: Route["handle"] = async () => ({ status: 200, body: null });

const Thing = z.object({ id: z.uuid(), title: z.string() });
const routes: Route[] = [
  {
    method: "GET",
    path: "/api/things",
    handle,
    docs: {
      summary: "List things",
      tag: "Things",
      query: z.object({ q: z.string().trim().optional(), limit: z.coerce.number().int().default(20) }),
      responses: { 200: { description: "The things", schema: z.object({ things: z.array(Thing) }) } },
    },
  },
  {
    method: "PATCH",
    path: "/api/things/:id",
    handle,
    docs: {
      summary: "Rename a thing",
      tag: "Things",
      params: z.object({ id: z.uuid() }),
      body: z.object({ title: z.string().trim().min(1) }),
      responses: { 200: { description: "Renamed", schema: Thing }, 404: { description: "No such thing" } },
    },
  },
  { method: "DELETE", path: "/api/things/:id", handle },
];

describe("openApiDocument", () => {
  const document = openApiDocument(routes);
  const operation = (path: string, method: string) => document.paths[path]?.[method] as Record<string, any>;

  it("is an OpenAPI 3.1 document that always includes /api/health", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(operation("/api/health", "get")).toMatchObject({ tags: ["Health"] });
  });

  it("writes path parameters the OpenAPI way and documents them", () => {
    const patch = operation("/api/things/{id}", "patch");

    expect(patch.parameters).toEqual([
      { name: "id", in: "path", required: true, schema: expect.objectContaining({ format: "uuid" }) },
    ]);
  });

  it("turns the query schema into optional or required parameters", () => {
    const parameters = operation("/api/things", "get").parameters as { name: string; required: boolean }[];

    expect(parameters.map(({ name, required }) => ({ name, required }))).toEqual([
      { name: "q", required: false },
      { name: "limit", required: false },
    ]);
  });

  it("describes the request body as the client sends it and the response as the API returns it", () => {
    const patch = operation("/api/things/{id}", "patch");

    expect(patch.requestBody.content["application/json"].schema).toMatchObject({
      type: "object",
      properties: { title: { type: "string", minLength: 1 } },
      required: ["title"],
    });
    expect(patch.responses["200"].content["application/json"].schema.required).toEqual(["id", "title"]);
  });

  it("points error responses at the shared error body", () => {
    const patch = operation("/api/things/{id}", "patch");

    expect(patch.responses["404"]).toEqual({ $ref: "#/components/responses/Error404", description: "No such thing" });
    expect(document.components).toMatchObject({
      schemas: { ApiError: { properties: { error: expect.any(Object) } } },
      responses: { Error404: expect.any(Object), Error401: expect.any(Object), Error429: expect.any(Object) },
    });
  });

  it("still lists a route without docs", () => {
    expect(operation("/api/things/{id}", "delete")).toMatchObject({
      summary: "DELETE /api/things/:id",
      tags: ["Other"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
    });
  });

  it("is plain JSON", () => {
    expect(JSON.parse(JSON.stringify(document))).toEqual(document);
  });
});
