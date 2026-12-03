import { Contact, ContactList, type CreateContactInput, type UpdateContactInput } from "@app/contracts";
import { NoContent, request, type Result } from "./api";

// Browser calls of the contacts example, through the same-origin /api proxy.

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
