import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Route } from "@app/api-core";
import type { RunningServer } from "@app/api-core/testing";
import type { Database } from "@app/database";
import { buildApp } from "../app.js";

/** Starts the real Express app on a free port. Only for tests. */
export async function startTestServer(db: Database, routes?: Route[]): Promise<RunningServer> {
  const server = buildApp({ db, routes }).listen(0, "127.0.0.1"); // port 0 = any free port
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections(); // don't wait for idle keep-alive sockets
      }),
  };
}
