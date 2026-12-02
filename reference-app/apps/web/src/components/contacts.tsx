"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import type { Contact } from "@app/contracts";
import { createContact, fetchContacts } from "@/lib/api";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; contacts: Contact[] };

/** Form + list. Owns the contacts state so a new contact appears at the top right away. */
export function Contacts() {
  // Starts as "loading", so the first fetch only has to set the final state.
  const [list, setList] = useState<ListState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    void loadContacts().then((state) => {
      if (!cancelled) setList(state);
    });
    return () => {
      cancelled = true; // ignore a late response if the component unmounted
    };
  }, []);

  async function retry() {
    setList({ status: "loading" });
    setList(await loadContacts());
  }

  function handleCreated(contact: Contact) {
    setList((current) =>
      current.status === "ready" ? { status: "ready", contacts: [contact, ...current.contacts] } : current,
    );
  }

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ContactForm onCreated={handleCreated} />
      <ContactList state={list} onRetry={retry} />
    </div>
  );
}

async function loadContacts(): Promise<ListState> {
  const result = await fetchContacts();
  return result.ok
    ? { status: "ready", contacts: result.data.contacts }
    : { status: "error", message: result.error.message };
}

type FieldErrors = Partial<Record<"name" | "email", string>>;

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

    // Field errors come from the API (400 validation, 409 duplicate email).
    const fields = result.error.fields ?? {};
    setFieldErrors({ name: fields.name?.[0], email: fields.email?.[0] });
    setMessage({ kind: "error", text: result.error.message });
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-lavender/20 bg-plum-soft p-6">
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

function ContactList({ state, onRetry }: { state: ListState; onRetry: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} aria-busy={state.status === "loading"}>
      <h2 id={`${id}-title`} className="mb-4 text-lg font-semibold">
        Contacts
        {state.status === "ready" && (
          <span className="ml-2 text-sm font-normal text-warm/60">({state.contacts.length})</span>
        )}
      </h2>

      {state.status === "loading" && <p className="text-warm/60">Loading contacts…</p>}

      {state.status === "error" && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4">
          <p className="mb-3">Couldn&apos;t load contacts. {state.message}</p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg border border-lavender/40 px-3 py-1.5 text-sm hover:bg-lavender/10"
          >
            Try again
          </button>
        </div>
      )}

      {state.status === "ready" && state.contacts.length === 0 && (
        <p className="rounded-xl border border-dashed border-lavender/25 p-6 text-center text-warm/60">
          No contacts yet. Add the first one with the form.
        </p>
      )}

      {state.status === "ready" && state.contacts.length > 0 && (
        <ul className="flex flex-col gap-3" data-testid="contact-list">
          {state.contacts.map((contact) => (
            <li key={contact.id} className="rounded-xl border border-lavender/15 bg-plum-soft px-4 py-3">
              <p className="font-medium">{contact.name}</p>
              <p className="font-mono text-sm text-warm/70">{contact.email}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
