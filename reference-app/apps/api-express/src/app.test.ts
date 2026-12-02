import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { describeApiContract } from "@app/api-core/testing";
import { buildApp } from "./app.js";

// Runs the shared HTTP contract suite against the Express implementation.
describeApiContract("Express", async (db) => {
  const server = buildApp({ db }).listen(0, "127.0.0.1"); // port 0 = any free port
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
});
