import type { AddressInfo } from "node:net";
import { describeApiContract } from "@app/api-core/testing";
import { buildApp } from "./app.js";

// Runs the shared HTTP contract suite against the Fastify implementation.
describeApiContract("Fastify", async (db) => {
  const app = buildApp({ db });
  await app.listen({ port: 0, host: "127.0.0.1" }); // port 0 = any free port
  const { port } = app.server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => app.close(),
  };
});
