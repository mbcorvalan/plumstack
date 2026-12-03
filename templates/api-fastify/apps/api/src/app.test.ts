import { describeApiContract } from "@app/api-core/testing";
import { startTestServer } from "./test/server.js";

// Runs the shared HTTP contract suite against the Fastify implementation.
describeApiContract("Fastify", (db, options) => startTestServer(db, options));
