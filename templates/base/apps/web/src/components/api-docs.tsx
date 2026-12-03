"use client";

import { useEffect, useState } from "react";
import { request } from "@/lib/api";

/** The parts of the OpenAPI document (GET /api/openapi.json) this page shows. */
type JsonSchema = {
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: JsonSchema | boolean;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  $ref?: string;
};
type Parameter = { name: string; in: string; required: boolean; schema: JsonSchema };
type Content = Record<string, { schema: JsonSchema }>;
type Operation = {
  summary: string;
  description?: string;
  tags: string[];
  parameters: Parameter[];
  requestBody?: { content: Content };
  responses: Record<string, { description: string; content?: Content; $ref?: string }>;
};
type OpenApi = {
  info: { title: string; version: string; description?: string };
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, JsonSchema> };
};

// The API builds this document from the same contracts it validates with (api-core openapi.ts).
const OpenApiDocument = { parse: (value: unknown) => value as OpenApi };

const METHOD_COLORS: Record<string, string> = {
  get: "bg-ok/15 text-ok",
  post: "bg-lavender/20 text-lavender",
  patch: "bg-amber-300/15 text-amber-200",
  delete: "bg-danger/15 text-danger",
};

/** A JSON Schema as a short TypeScript-like type, e.g. `{ name: string (1–100) }`. */
function typeOf(schema: JsonSchema | undefined, indent = ""): string {
  if (!schema) return "unknown";
  if (schema.$ref) return schema.$ref.split("/").pop()!;
  const union = schema.anyOf ?? schema.oneOf;
  if (union) return union.map((option) => typeOf(option, indent)).join(" | ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (Array.isArray(schema.type)) return schema.type.map((type) => typeOf({ ...schema, type }, indent)).join(" | ");

  switch (schema.type) {
    case "object": {
      if (schema.properties === undefined) {
        const values = typeof schema.additionalProperties === "object" ? typeOf(schema.additionalProperties, indent) : "unknown";
        return `Record<string, ${values}>`;
      }
      const inner = `${indent}  `;
      const lines = Object.entries(schema.properties).map(([name, property]) => {
        const optional = schema.required?.includes(name) ? "" : "?";
        return `${inner}${name}${optional}: ${typeOf(property, inner)}`;
      });
      return `{\n${lines.join("\n")}\n${indent}}`;
    }
    case "array":
      return `Array<${typeOf(schema.items, indent)}>`;
    default:
      return `${schema.type ?? "unknown"}${constraints(schema)}`;
  }
}

function constraints(schema: JsonSchema): string {
  const notes: string[] = [];
  if (schema.format) notes.push(schema.format);
  const min = schema.minLength ?? schema.minimum;
  const max = schema.maxLength ?? schema.maximum;
  // Skip the "any safe integer" upper bound Zod adds to every integer.
  if (min !== undefined || (max !== undefined && max < Number.MAX_SAFE_INTEGER)) {
    notes.push(`${min ?? ""}–${max !== undefined && max < Number.MAX_SAFE_INTEGER ? max : ""}`);
  }
  if (schema.default !== undefined) notes.push(`default ${JSON.stringify(schema.default)}`);
  return notes.length > 0 ? ` (${notes.join(", ")})` : "";
}

function Schema({ content }: { content: Content }) {
  return Object.entries(content).map(([type, { schema }]) => (
    <div key={type} className="mt-1">
      <p className="text-xs text-warm/50">{type}</p>
      <pre className="mt-1 overflow-x-auto rounded-lg bg-plum p-3 font-mono text-sm text-warm/90">{typeOf(schema)}</pre>
    </div>
  ));
}

function Endpoint({ method, path, operation }: { method: string; path: string; operation: Operation }) {
  return (
    <article className="rounded-xl border border-lavender/15 p-4" data-testid="api-endpoint">
      <h3 className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 font-mono text-xs font-semibold uppercase ${METHOD_COLORS[method] ?? ""}`}>
          {method}
        </span>
        <code className="font-mono text-sm">{path}</code>
      </h3>
      <p className="mt-2">{operation.summary}</p>
      {operation.description && <p className="mt-1 text-sm text-warm/70">{operation.description}</p>}

      {operation.parameters.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-sm">
          {operation.parameters.map((parameter) => (
            <li key={`${parameter.in}-${parameter.name}`}>
              <code className="font-mono text-lavender">
                {parameter.name}
                {parameter.required ? "" : "?"}
              </code>{" "}
              <span className="text-warm/50">({parameter.in})</span> {typeOf(parameter.schema)}
            </li>
          ))}
        </ul>
      )}

      {operation.requestBody && (
        <div className="mt-3">
          <p className="text-sm font-medium">Body</p>
          <Schema content={operation.requestBody.content} />
        </div>
      )}

      <dl className="mt-3 flex flex-col gap-2 text-sm">
        {Object.entries(operation.responses).map(([status, response]) => (
          <div key={status}>
            <dt className="inline font-mono font-semibold">{status}</dt>{" "}
            <dd className="inline text-warm/80">
              {response.description}
              {response.$ref && <span className="text-warm/50"> · error body</span>}
            </dd>
            {response.content && <Schema content={response.content} />}
          </div>
        ))}
      </dl>
    </article>
  );
}

/** Every API route, grouped by tag, from GET /api/openapi.json. */
export function ApiDocs() {
  const [document, setDocument] = useState<OpenApi>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await request("/api/openapi.json", OpenApiDocument, { cache: "no-store" });
      if (cancelled) return;
      if (result.ok) setDocument(result.data);
      else setError(result.error.message);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p role="alert" className="text-danger">{error}</p>;
  if (!document) return <p className="text-warm/70">Loading…</p>;

  const groups = new Map<string, { method: string; path: string; operation: Operation }[]>();
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const tag = operation.tags[0] ?? "Other";
      groups.set(tag, [...(groups.get(tag) ?? []), { method, path, operation }]);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {document.info.description && <p className="text-sm text-warm/70">{document.info.description}</p>}
      {[...groups].map(([tag, endpoints]) => (
        <section key={tag} aria-label={tag} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{tag}</h2>
          {endpoints.map((endpoint) => (
            <Endpoint key={`${endpoint.method} ${endpoint.path}`} {...endpoint} />
          ))}
        </section>
      ))}
      <section aria-label="Error body" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Error body</h2>
        <pre className="overflow-x-auto rounded-lg bg-plum-soft p-3 font-mono text-sm text-warm/90">
          {typeOf(document.components.schemas.ApiError)}
        </pre>
      </section>
    </div>
  );
}
