# Building with Claude

This project ships a server-side Claude client in `apps/api/src/ai/`. This guide shows how to grow it into a **workflow** (your code decides every step) or an **agent** (Claude decides which tools to call, inside limits you set). The examples are starting points: shape them around your product.

## What is already here

| File | Purpose |
| --- | --- |
| `apps/api/src/ai/claude.ts` | `loadClaudeConfig()` reads `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` when called; `createClaudeClient()` builds the SDK client; `askClaude()` sends one prompt with a timeout and returns the text |
| `apps/api/src/ai/check.ts` | Logic of `pnpm ai:check` (fixed prompt, timeout, clear errors, key never printed) |
| `apps/api/src/ai/claude.test.ts` | Tests with a fake client and a local fake API: no real calls, no key needed |

Rules that keep it safe:

- **Server only.** Import `ai/*` from `apps/api` code only. Never read the key in `apps/web`, and never name a variable `NEXT_PUBLIC_ANTHROPIC_*`: Next.js would ship it to the browser.
- **Read config on use.** Call `loadClaudeConfig()` inside the function that needs Claude, so the rest of the API keeps working without a key.
- **Protect any endpoint that calls Claude.** Each request spends from your account: require authentication and add a rate limit before exposing one.
- **Test with fakes.** Pass a fake `MessagesClient` (see `claude.test.ts`); keep real calls for a manual `pnpm ai:check`.

## Choosing a model

`ANTHROPIC_MODEL` accepts any model your account can use. The list with prices and context sizes is at https://platform.claude.com/docs/en/about-claude/models. `pnpm ai:check` reports a 404 if the model doesn't exist or isn't available to your key. The default, `claude-opus-5-5`, is the most capable general model; a smaller model is cheaper and faster for simple, high-volume tasks.

## Workflow: a fixed sequence in code

Use a workflow when you know the steps in advance. Example: turn a pasted email signature into a contact. Code validates the input, asks Claude for structured output, validates that output with the **same contract** the API uses, and saves it.

The examples below use Zod and the contracts directly from `apps/api`. Add them once:

```bash
pnpm --filter @app/api add zod@4.6.7 "@app/contracts@workspace:*"
```

```ts
// apps/api/src/ai/extract-contact.ts
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { CreateContactInput } from "@app/contracts";
import { createContact, type Database } from "@app/database";
import { z } from "zod";
import { createClaudeClient, loadClaudeConfig } from "./claude.js";

const Extracted = z.object({ name: z.string(), email: z.string() });

export async function contactFromSignature(db: Database, signature: string) {
  // 1. Validate the input before spending tokens.
  const text = z.string().trim().min(1).max(2_000).parse(signature);

  // 2. Ask Claude for JSON that matches a schema.
  const config = loadClaudeConfig();
  const client = createClaudeClient(config);
  const response = await client.messages.parse(
    {
      model: config.model,
      max_tokens: 1_024,
      system: "Extract the person's full name and email address from the text.",
      messages: [{ role: "user", content: text }],
      output_config: { format: zodOutputFormat(Extracted) },
    },
    { timeout: 30_000 },
  );
  if (!response.parsed_output) throw new Error("Claude did not return a contact");

  // 3. Validate the output with the API's own rules (trims, lowercases, checks the email).
  const contact = CreateContactInput.parse(response.parsed_output);

  // 4. Act on it with the existing database function.
  return createContact(db, contact);
}
```

Add a test that passes a fake client and checks each failure path: empty input, no parsed output, invalid email.

## Agent: Claude chooses the tools

Use an agent when the steps depend on what Claude finds. You give it **tools** (functions it may call), the SDK runs the **loop** (call Claude → run the tools it asked for → send results back), and you set a **step limit**. Example: answer questions about the contacts.

```ts
// apps/api/src/ai/contacts-agent.ts
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { listContacts, type Database } from "@app/database";
import { z } from "zod";
import { createClaudeClient, loadClaudeConfig } from "./claude.js";

export async function askAboutContacts(db: Database, question: string) {
  const config = loadClaudeConfig();
  const client = createClaudeClient(config);

  // Tools are read-only here. Gate anything that writes (ask the user first, or return "declined").
  const searchContacts = betaZodTool({
    name: "search_contacts",
    description: "Search contacts by part of their name or email. Returns at most 20 matches.",
    inputSchema: z.object({ query: z.string().min(1) }),
    run: async ({ query }) => {
      const q = query.toLowerCase();
      const matches = (await listContacts(db)).filter(
        (c) => c.name.toLowerCase().includes(q) || c.email.includes(q),
      );
      return JSON.stringify(matches.slice(0, 20));
    },
  });

  const final = await client.beta.messages.toolRunner(
    {
      model: config.model,
      max_tokens: 16_000,
      max_iterations: 5, // step limit: at most 5 model calls
      system: "You answer questions about the user's contacts. Use the tools; never invent contacts.",
      tools: [searchContacts],
      messages: [{ role: "user", content: question }],
    },
    { signal: AbortSignal.timeout(60_000) }, // one deadline for the whole loop
  );

  if (final.stop_reason !== "end_turn") {
    throw new Error(`The agent stopped early (${final.stop_reason})`);
  }
  return final.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
}
```

Limits worth keeping in any agent: a step limit (`max_iterations`), a timeout, read-only tools by default, small tool results (paginate instead of returning everything), and a log of each tool call.

If you would rather not host the loop yourself, Anthropic's **Managed Agents** runs the agent loop and a sandbox for its tools on Anthropic's side (beta): https://platform.claude.com/docs/en/managed-agents/overview.

## Exposing it over HTTP

Put the HTTP rules in `packages/api-core` like the contacts handlers (a handler returning `{ status, body }`, a contract in `packages/contracts`), then add the route to `apps/api`. Map `ClaudeConfigError` to 503, `ClaudeTimeoutError` to 504, and never include the key or raw SDK errors in responses.

## References

- API and SDK docs: https://platform.claude.com/docs
- TypeScript SDK: https://github.com/anthropics/anthropic-sdk-typescript
