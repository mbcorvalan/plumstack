"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Contact } from "@app/contracts";
import { createContact, deleteContact, fetchContacts, updateContact } from "@/lib/contacts";

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 300;

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; contacts: Contact[]; nextCursor: string | null; total: number };

/** Form + searchable, paginated list. Owns the list state so changes show up right away. */
export function Contacts() {
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [search, setSearch] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  // Typing fires several searches; only the newest one may update the list.
  const latestRequest = useRef(0);

  const loadFirstPage = useCallback(async (query: string) => {
    const requestId = ++latestRequest.current;
    const result = await fetchContacts({ search: query.trim() });
    if (requestId !== latestRequest.current) return; // a newer search already started
    setLoadMoreError(null);
    setList(result.ok ? { status: "ready", ...result.data } : { status: "error", message: result.error.message });
  }, []);

  // First load, and again whenever the search changes (debounced).
  useEffect(() => {
    const timer = setTimeout(() => void loadFirstPage(search), search === "" ? 0 : SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, loadFirstPage]);

  async function retry() {
    setList({ status: "loading" });
    await loadFirstPage(search);
  }

  async function loadMore() {
    if (list.status !== "ready" || !list.nextCursor) return;
    const requestId = latestRequest.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    const result = await fetchContacts({ cursor: list.nextCursor, search: search.trim() });
    setLoadingMore(false);
    if (requestId !== latestRequest.current) return; // the search changed meanwhile
    if (!result.ok) {
      setLoadMoreError(result.error.message);
      return;
    }
    setList((current) =>
      current.status === "ready"
        ? { ...result.data, status: "ready", contacts: [...current.contacts, ...result.data.contacts] }
        : current,
    );
  }

  function handleCreated(contact: Contact) {
    // With a search active the new contact may not match it: ask the API instead of guessing.
    if (search.trim() !== "") {
      void loadFirstPage(search);
      return;
    }
    setList((current) =>
      current.status === "ready"
        ? { ...current, contacts: [contact, ...current.contacts], total: current.total + 1 }
        : current,
    );
  }

  function handleUpdated(contact: Contact) {
    setList((current) =>
      current.status === "ready"
        ? { ...current, contacts: current.contacts.map((item) => (item.id === contact.id ? contact : item)) }
        : current,
    );
  }

  function handleDeleted(id: string) {
    setList((current) =>
      current.status === "ready"
        ? { ...current, contacts: current.contacts.filter((item) => item.id !== id), total: current.total - 1 }
        : current,
    );
  }

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ContactForm onCreated={handleCreated} />
      <ContactList
        state={list}
        search={search}
        onSearch={setSearch}
        onRetry={retry}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
      />
    </div>
  );
}

type FieldErrors = Partial<Record<"name" | "email", string>>;

/** Field errors come from the API (400 validation, 409 duplicate email). */
function fieldErrorsOf(fields: Record<string, string[]> | undefined): FieldErrors {
  return { name: fields?.name?.[0], email: fields?.email?.[0] };
}

function ContactForm({ onCreated }: { onCreated: (contact: Contact) => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    setFieldErrors({});

    const result = await createContact({ name, email });
    setSubmitting(false);

    if (result.ok) {
      onCreated(result.data);
      setName("");
      setEmail("");
      setMessage({ kind: "success", text: `${result.data.name} was added.` });
      return;
    }

    setFieldErrors(fieldErrorsOf(result.error.fields));
    setMessage({ kind: "error", text: result.error.message });
  }

  return (
    <section aria-labelledby={`${id}-title`} className="self-start rounded-2xl border border-lavender/20 bg-plum-soft p-6">
      <h2 id={`${id}-title`} className="mb-4 text-lg font-semibold">
        New contact
      </h2>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Field
          id={`${id}-name`}
          label="Name"
          value={name}
          onChange={setName}
          error={fieldErrors.name}
          autoComplete="name"
        />
        <Field
          id={`${id}-email`}
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          error={fieldErrors.email}
          autoComplete="email"
        />
        <button
          type="submit"
          disabled={submitting}
          className="mt-2 rounded-lg bg-lavender px-4 py-2.5 font-semibold text-plum transition hover:bg-lavender/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? "Saving…" : "Add contact"}
        </button>
        <p
          role="status"
          className={`min-h-6 text-sm ${message?.kind === "error" ? "text-danger" : "text-ok"}`}
        >
          {message?.text}
        </p>
      </form>
    </section>
  );
}

function Field(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
}) {
  const errorId = `${props.id}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-sm font-medium text-warm/80">
        {props.label}
      </label>
      <input
        id={props.id}
        name={props.label.toLowerCase()}
        type={props.type ?? "text"}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        autoComplete={props.autoComplete}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? errorId : undefined}
        className="rounded-lg border border-lavender/25 bg-plum px-3 py-2 text-warm placeholder:text-warm/40 focus:border-lavender focus:outline-none aria-invalid:border-danger"
      />
      {props.error && (
        <p id={errorId} className="text-sm text-danger">
          {props.error}
        </p>
      )}
    </div>
  );
}

const SMALL_BUTTON =
  "rounded-lg border border-lavender/40 px-3 py-1.5 text-sm hover:bg-lavender/10 focus-visible:outline-2 focus-visible:outline-lavender disabled:cursor-wait disabled:opacity-60";
const DANGER_BUTTON =
  "rounded-lg bg-danger px-3 py-1.5 text-sm font-semibold text-plum hover:bg-danger/90 focus-visible:outline-2 focus-visible:outline-danger disabled:cursor-wait disabled:opacity-60";

function ContactList(props: {
  state: ListState;
  search: string;
  onSearch: (value: string) => void;
  onRetry: () => void;
  onLoadMore: () => void;
  loadingMore: boolean;
  loadMoreError: string | null;
  onUpdated: (contact: Contact) => void;
  onDeleted: (id: string) => void;
}) {
  const { state } = props;
  const id = useId();
  const searching = props.search.trim() !== "";

  return (
    <section aria-labelledby={`${id}-title`} aria-busy={state.status === "loading"}>
      <h2 id={`${id}-title`} className="mb-4 text-lg font-semibold">
        Contacts
        {state.status === "ready" && (
          <>
            {" "}
            <span className="ml-1 text-sm font-normal text-warm/60">({state.total})</span>
          </>
        )}
      </h2>

      <div className="mb-4 flex flex-col gap-1.5">
        <label htmlFor={`${id}-search`} className="sr-only">
          Search contacts
        </label>
        <input
          id={`${id}-search`}
          type="search"
          value={props.search}
          onChange={(event) => props.onSearch(event.target.value)}
          placeholder="Search by name or email"
          className="rounded-lg border border-lavender/25 bg-plum px-3 py-2 text-warm placeholder:text-warm/40 focus:border-lavender focus:outline-none"
        />
      </div>

      {state.status === "loading" && <p className="text-warm/60">Loading contacts…</p>}

      {state.status === "error" && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4">
          <p className="mb-3">Couldn&apos;t load contacts. {state.message}</p>
          <button type="button" onClick={props.onRetry} className={SMALL_BUTTON}>
            Try again
          </button>
        </div>
      )}

      {state.status === "ready" && state.contacts.length === 0 && (
        <p className="rounded-xl border border-dashed border-lavender/25 p-6 text-center text-warm/60">
          {searching ? `No contacts match "${props.search.trim()}".` : "No contacts yet. Add the first one with the form."}
        </p>
      )}

      {state.status === "ready" && state.contacts.length > 0 && (
        <>
          <ul className="flex flex-col gap-3" data-testid="contact-list">
            {state.contacts.map((contact) => (
              <ContactItem key={contact.id} contact={contact} onUpdated={props.onUpdated} onDeleted={props.onDeleted} />
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-warm/60">
            <span>
              Showing {state.contacts.length} of {state.total}
            </span>
            {state.nextCursor && (
              <button type="button" onClick={props.onLoadMore} disabled={props.loadingMore} className={SMALL_BUTTON}>
                {props.loadingMore ? "Loading…" : "Load more"}
              </button>
            )}
            {props.loadMoreError && (
              <span role="alert" className="text-danger">
                {props.loadMoreError}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

type ItemMode = "view" | "edit" | "confirm-delete";

/** One contact: shows it, edits it in place, or asks before deleting it. */
function ContactItem({
  contact,
  onUpdated,
  onDeleted,
}: {
  contact: Contact;
  onUpdated: (contact: Contact) => void;
  onDeleted: (id: string) => void;
}) {
  const [mode, setMode] = useState<ItemMode>("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function show(next: ItemMode) {
    setError(null);
    setMode(next);
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    const result = await deleteContact(contact.id);
    setBusy(false);
    // NOT_FOUND: someone else already deleted it, which is what we wanted.
    if (result.ok || result.error.code === "NOT_FOUND") {
      onDeleted(contact.id);
      return;
    }
    setError(result.error.message);
  }

  return (
    <li className="rounded-xl border border-lavender/15 bg-plum-soft px-4 py-3">
      {mode === "edit" ? (
        <EditContactForm
          contact={contact}
          onSaved={(updated) => {
            onUpdated(updated);
            show("view");
          }}
          onCancel={() => show("view")}
        />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">{contact.name}</p>
            <p className="font-mono text-sm break-all text-warm/70">{contact.email}</p>
          </div>
          {mode === "view" ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => show("edit")} aria-label={`Edit ${contact.name}`} className={SMALL_BUTTON}>
                Edit
              </button>
              <button
                type="button"
                onClick={() => show("confirm-delete")}
                aria-label={`Delete ${contact.name}`}
                className={SMALL_BUTTON}
              >
                Delete
              </button>
            </div>
          ) : (
            <div role="group" aria-label={`Confirm deleting ${contact.name}`} className="flex flex-wrap items-center gap-2">
              <span className="text-sm">Delete {contact.name}?</span>
              <button type="button" onClick={confirmDelete} disabled={busy} className={DANGER_BUTTON}>
                {busy ? "Deleting…" : "Yes, delete"}
              </button>
              <button type="button" onClick={() => show("view")} disabled={busy} className={SMALL_BUTTON}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function EditContactForm({
  contact,
  onSaved,
  onCancel,
}: {
  contact: Contact;
  onSaved: (contact: Contact) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(contact.name);
  const [email, setEmail] = useState(contact.email);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFieldErrors({});
    setMessage(null);

    const result = await updateContact(contact.id, { name, email });
    setSaving(false);

    if (result.ok) {
      onSaved(result.data);
      return;
    }
    setFieldErrors(fieldErrorsOf(result.error.fields));
    setMessage(result.error.message);
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-label={`Edit ${contact.name}`} className="flex flex-col gap-3">
      <Field id={`${id}-name`} label="Name" value={name} onChange={setName} error={fieldErrors.name} />
      <Field id={`${id}-email`} label="Email" type="email" value={email} onChange={setEmail} error={fieldErrors.email} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-lavender px-3 py-1.5 text-sm font-semibold text-plum hover:bg-lavender/90 disabled:cursor-wait disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className={SMALL_BUTTON}>
          Cancel
        </button>
        {message && (
          <span role="alert" className="text-sm text-danger">
            {message}
          </span>
        )}
      </div>
    </form>
  );
}
