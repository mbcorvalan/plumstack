import { ConnectionStatus } from "@/components/connection-status";
import { Contacts } from "@/components/contacts";
import { featurePanels } from "@/features";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-10 sm:px-8 sm:py-16">
      <header className="flex flex-col gap-4 border-b border-lavender/15 pb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Contacts</h1>
          <p className="mt-1 text-warm/70">
            Next.js → API → PostgreSQL. Add a contact, reload the page, and it&apos;s still here.
          </p>
        </div>
        <ConnectionStatus />
      </header>
      <Contacts />
      {featurePanels.map((Panel, index) => (
        <Panel key={index} />
      ))}
    </main>
  );
}
