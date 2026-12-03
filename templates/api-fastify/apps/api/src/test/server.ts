import type { AddressInfo } from "node:net";
import type { RunningServer } from "@app/api-core/testing";
import type { Database } from "@app/database";
import { buildApp, type AppOptions } from "../app.js";

/** Starts the real Fastify app on a free port. Only for tests. */
export async function startTestServer(db: Database, options: Omit<AppOptions, "db"> = {}): Promise<RunningServer> {
  const app = buildApp({ db, ...options });
  await app.listen({ port: 0, host: "127.0.0.1" }); // port 0 = any free port
  const { port } = app.server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => app.close(),
  };
}
