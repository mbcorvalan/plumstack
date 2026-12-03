import type { AddressInfo } from "node:net";
import type { Route } from "@app/api-core";
import type { RunningServer } from "@app/api-core/testing";
import type { Database } from "@app/database";
import { buildApp } from "../app.js";

/** Starts the real Fastify app on a free port. Only for tests. */
export async function startTestServer(db: Database, routes?: Route[]): Promise<RunningServer> {
  const app = buildApp({ db, routes });
  await app.listen({ port: 0, host: "127.0.0.1" }); // port 0 = any free port
  const { port } = app.server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => app.close(),
  };
}
