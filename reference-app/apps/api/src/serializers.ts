import type { Contact as ContactResponse } from "@app/contracts";
import type { Contact as ContactRecord } from "@app/database";

/** Database row → HTTP response shape (Date → ISO 8601 string). */
export function toContactResponse(contact: ContactRecord): ContactResponse {
  return {
    id: contact.id,
    name: contact.name,
    email: contact.email,
    createdAt: contact.createdAt.toISOString(),
  };
}
