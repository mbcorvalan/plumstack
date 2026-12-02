import {
  ApiError,
  Contact,
  ContactList,
  HealthResponse,
  type CreateContactInput,
  type UpdateContactInput,
} from "@app/contracts";

/** Result of a call: either the parsed data or a normalized error. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError["error"]; status: number };

const NETWORK_ERROR: ApiError["error"] = {
  code: "API_UNAVAILABLE",
  message: "Could not reach the server. Check your connection and try again.",
};

/** Schema for responses without a body (204). */
const NoContent = { parse: () => undefined };

/**
 * Calls a same-origin `/api/...` route (served by the Next.js proxy) and validates
 * the response with the shared contract, so the UI only ever handles known shapes.
 */
async function request<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
  init?: RequestInit,
): Promise<Result<T>> {
  let response: Response;
  try {
    const headers = init?.body === undefined ? init?.headers : { "content-type": "application/json", ...init.headers };
    response = await fetch(path, { ...init, headers });
  } catch {
    return { ok: false, status: 0, error: NETWORK_ERROR };
  }

  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);

  if (response.ok) {
    return { ok: true, data: schema.parse(body) };
  }

  const parsedError = ApiError.safeParse(body);
  return {
    ok: false,
    status: response.status,
    error: parsedError.success
      ? parsedError.data.error
      : { code: "INTERNAL_ERROR", message: `Unexpected response (${response.status})` },
  };
}

/** One page of contacts. Pass the previous page's `nextCursor` to get the next one. */
export function fetchContacts(options: { cursor?: string; search?: string } = {}): Promise<Result<ContactList>> {
  const params = new URLSearchParams();
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.search) params.set("q", options.search);
  const query = params.size > 0 ? `?${params}` : "";
  return request(`/api/contacts${query}`, ContactList, { cache: "no-store" });
}

export function createContact(input: CreateContactInput): Promise<Result<Contact>> {
  return request("/api/contacts", Contact, { method: "POST", body: JSON.stringify(input) });
}

export function updateContact(id: string, input: UpdateContactInput): Promise<Result<Contact>> {
  return request(`/api/contacts/${encodeURIComponent(id)}`, Contact, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteContact(id: string): Promise<Result<void>> {
  return request(`/api/contacts/${encodeURIComponent(id)}`, NoContent, { method: "DELETE" });
}

/** Health also has a meaningful body on 503, so it is handled separately. */
export async function fetchHealth(): Promise<{ api: "up" | "down"; database: "up" | "down" | "unknown" }> {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    const parsed = HealthResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) return { api: "down", database: "unknown" };
    return { api: "up", database: parsed.data.database };
  } catch {
    return { api: "down", database: "unknown" };
  }
}
