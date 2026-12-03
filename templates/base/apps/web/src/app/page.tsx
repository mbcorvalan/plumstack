import Link from "next/link";
import { ConnectionStatus } from "@/components/connection-status";
import { GettingStarted } from "@/components/getting-started";
import { featurePanels } from "@/features";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-10 sm:px-8 sm:py-16">
      <header className="flex flex-col gap-4 border-b border-lavender/15 pb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">__PROJECT_NAME__</h1>
          <p className="mt-1 text-warm/70">
            Next.js → __API_FRAMEWORK__ API → PostgreSQL ·{" "}
            <Link href="/api-docs" className="text-lavender hover:underline">
              API reference
            </Link>
          </p>
        </div>
        <ConnectionStatus />
      </header>
      {featurePanels.length === 0 ? (
        <GettingStarted />
      ) : (
        featurePanels.map((Panel, index) => <Panel key={index} />)
      )}
    </main>
  );
}
