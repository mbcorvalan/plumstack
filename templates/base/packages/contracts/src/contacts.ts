import { z } from "zod";

export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;
export const SEARCH_MAX_LENGTH = 100;
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;

/** A contact's name: trimmed, 1–100 characters. */
const ContactName = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, { error: "Name is required" })
  .max(NAME_MAX_LENGTH, { error: `Name must be at most ${NAME_MAX_LENGTH} characters` });

/** A contact's email: trimmed and lowercased, then validated. */
const ContactEmail = z
  .string({ error: "Email is required" })
  .trim()
  .toLowerCase()
  // `pipe` runs the format checks on the already-normalized value.
  .pipe(
    z
      .email({ error: "Enter a valid email address" })
      .max(EMAIL_MAX_LENGTH, { error: `Email must be at most ${EMAIL_MAX_LENGTH} characters` }),
  );

/**
 * Body of `POST /api/contacts`.
 * Parsing also normalizes: the name is trimmed, the email is trimmed and lowercased,
 * so " Ada@Example.COM " and "ada@example.com" are treated as the same contact.
 */
export const CreateContactInput = z.object(
  { name: ContactName, email: ContactEmail },
  // Used when the body is not an object at all (null, a string, an array...).
  { error: "Request body must be a JSON object with name and email" },
);
/** What the client sends (before normalization). */
export type CreateContactInput = z.input<typeof CreateContactInput>;
/** What the server works with (after normalization). */
export type CreateContactData = z.output<typeof CreateContactInput>;

/** Body of `PATCH /api/contacts/:id`: the fields to change (at least one), same rules as creating. */
export const UpdateContactInput = z
  .object(
    { name: ContactName.optional(), email: ContactEmail.optional() },
    { error: "Request body must be a JSON object with name and/or email" },
  )
  .refine((data) => data.name !== undefined || data.email !== undefined, {
    error: "Send name and/or email to update",
  });
export type UpdateContactInput = z.input<typeof UpdateContactInput>;
export type UpdateContactData = z.output<typeof UpdateContactInput>;

/** The `:id` in `/api/contacts/:id`. Anything that isn't a UUID can't be a contact. */
export const ContactId = z.uuid();

/**
 * Query of `GET /api/contacts?limit=&cursor=&q=`.
 * - `limit`: page size (1–100, default 20).
 * - `cursor`: `nextCursor` from the previous page; omit it for the first page.
 * - `q`: case-insensitive search in name and email; empty means "no filter".
 */
export const ListContactsQuery = z.object({
  limit: z.coerce
    .number({ error: "limit must be a number" })
    .int({ error: "limit must be a whole number" })
    .min(1, { error: "limit must be at least 1" })
    .max(PAGE_SIZE_MAX, { error: `limit must be at most ${PAGE_SIZE_MAX}` })
    .default(PAGE_SIZE_DEFAULT),
  cursor: z.string().min(1).optional(),
  q: z
    .string()
    .trim()
    .max(SEARCH_MAX_LENGTH, { error: `Search must be at most ${SEARCH_MAX_LENGTH} characters` })
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
});
export type ListContactsQuery = z.input<typeof ListContactsQuery>;
export type ListContactsParams = z.output<typeof ListContactsQuery>;

/** A contact as it travels over HTTP (dates are ISO 8601 strings in JSON). */
export const Contact = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  createdAt: z.iso.datetime(),
});
export type Contact = z.infer<typeof Contact>;

/** Body of `GET /api/contacts`: one page, newest first. */
export const ContactList = z.object({
  contacts: z.array(Contact),
  /** Pass as `cursor` to get the next page; `null` on the last page. */
  nextCursor: z.string().nullable(),
  /** How many contacts match the search (all pages). */
  total: z.number().int().min(0),
});
export type ContactList = z.infer<typeof ContactList>;
