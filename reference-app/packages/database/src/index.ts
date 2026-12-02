export { createDatabase, type Database } from "./client.js";
export { pingDatabase } from "./health.js";
export {
  createContact,
  listContacts,
  DuplicateEmailError,
  type Contact,
  type NewContact,
} from "./contacts.js";
