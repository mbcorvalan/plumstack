export { createDatabase, type Database } from "./client.js";
export { pingDatabase } from "./health.js";
export {
  createContact,
  updateContact,
  deleteContact,
  listContacts,
  ContactNotFoundError,
  DuplicateEmailError,
  type Contact,
  type ContactChanges,
  type ContactPage,
  type ListContactsOptions,
  type NewContact,
  type PagePosition,
} from "./contacts.js";
