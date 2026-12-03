const STEPS = [
  { title: "Model", where: "packages/database/prisma/schema.prisma", then: "pnpm db:migrate:dev --name <change>" },
  { title: "Contract", where: "packages/contracts/src/", then: "Zod schemas shared by the API and this app" },
  { title: "Route", where: "packages/api-core/src/", then: "register it in apps/api/src/features.ts" },
  { title: "Screen", where: "apps/web/src/components/", then: "register it in apps/web/src/features.tsx" },
];

/** Shown on the home page until a feature registers a panel in features.tsx. */
export function GettingStarted() {
  return (
    <section aria-labelledby="getting-started-title" className="rounded-2xl border border-lavender/20 bg-plum-soft p-6">
      <h2 id="getting-started-title" className="text-lg font-semibold">
        Your app starts here
      </h2>
      <p className="mt-1 text-warm/70">
        Web, API and database are connected. Build your first feature in four steps; AGENTS.md walks through each
        one.
      </p>
      <ol className="mt-5 grid gap-4 sm:grid-cols-2">
        {STEPS.map((step, index) => (
          <li key={step.title} className="rounded-xl border border-lavender/15 p-4">
            <p className="font-medium">
              {index + 1}. {step.title}
            </p>
            <p className="mt-1 break-words font-mono text-sm text-lavender">{step.where}</p>
            <p className="mt-1 text-sm text-warm/70">{step.then}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
