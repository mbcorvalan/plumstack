import type { Metadata } from "next";
import Link from "next/link";
import { ApiDocs } from "@/components/api-docs";

export const metadata: Metadata = { title: "API reference · __PROJECT_NAME__" };

/** /api-docs: the API's routes, read from GET /api/openapi.json. */
export default function ApiDocsPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-10 sm:px-8 sm:py-16">
      <header className="flex flex-col gap-2 border-b border-lavender/15 pb-6">
        <Link href="/" className="text-sm text-lavender hover:underline">
          ← __PROJECT_NAME__
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">API reference</h1>
        <p className="text-warm/70">
          Generated from the Zod contracts. Use{" "}
          <a href="/api/openapi.json" className="font-mono text-lavender hover:underline">
            /api/openapi.json
          </a>{" "}
          with Postman, Insomnia, Bruno or a client generator.
        </p>
      </header>
      <ApiDocs />
    </main>
  );
}
