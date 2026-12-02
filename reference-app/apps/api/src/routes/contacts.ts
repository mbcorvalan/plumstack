import type { FastifyInstance } from "fastify";
import { CreateContactInput, toValidationError, type ApiError, type ContactList } from "@app/contracts";
import { createContact, DuplicateEmailError, listContacts, type Database } from "@app/database";
import { toContactResponse } from "../serializers.js";

export function registerContactRoutes(app: FastifyInstance, db: Database): void {
  app.get("/api/contacts", async () => {
    const contacts = await listContacts(db);
    const body: ContactList = { contacts: contacts.map(toContactResponse) };
    return body;
  });

  app.post("/api/contacts", async (request, reply) => {
    // Validate + normalize with the shared contract (same rules as the Express API).
    const parsed = CreateContactInput.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send(toValidationError(parsed.error));
    }

    try {
      const contact = await createContact(db, parsed.data);
      return reply.code(201).send(toContactResponse(contact));
    } catch (error) {
      if (error instanceof DuplicateEmailError) {
        const body: ApiError = {
          error: {
            code: "EMAIL_TAKEN",
            message: "A contact with this email already exists",
            fields: { email: ["This email is already registered"] },
          },
        };
        return reply.code(409).send(body);
      }
      throw error; // handled by the app-wide error handler (500 or 503)
    }
  });
}
