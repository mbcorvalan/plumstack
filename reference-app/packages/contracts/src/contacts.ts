import { z } from "zod";

export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;

/**
 * Body of `POST /api/contacts`.
 * Parsing also normalizes: the name is trimmed, the email is trimmed and lowercased,
 * so " Ada@Example.COM " and "ada@example.com" are treated as the same contact.
 */
export const CreateContactInput = z.object(
  {
    name: z
      .string({ error: "Name is required" })
      .trim()
      .min(1, { error: "Name is required" })
      .max(NAME_MAX_LENGTH, { error: `Name must be at most ${NAME_MAX_LENGTH} characters` }),
    email: z
      .string({ error: "Email is required" })
      .trim()
      .toLowerCase()
      // `pipe` runs the format checks on the already-normalized value.
      .pipe(
        z
          .email({ error: "Enter a valid email address" })
          .max(EMAIL_MAX_LENGTH, { error: `Email must be at most ${EMAIL_MAX_LENGTH} characters` }),
      ),
  },
  // Used when the body is not an object at all (null, a string, an array...).
  { error: "Request body must be a JSON object with name and email" },
);
/** What the client sends (before normalization). */
export type CreateContactInput = z.input<typeof CreateContactInput>;
/** What the server works with (after normalization). */
export type CreateContactData = z.output<typeof CreateContactInput>;

/** A contact as it travels over HTTP (dates are ISO 8601 strings in JSON). */
export const Contact = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  createdAt: z.iso.datetime(),
});
export type Contact = z.infer<typeof Contact>;

/** Body of `GET /api/contacts` (an object, so fields like pagination can be added later). */
export const ContactList = z.object({
  contacts: z.array(Contact),
});
export type ContactList = z.infer<typeof ContactList>;
