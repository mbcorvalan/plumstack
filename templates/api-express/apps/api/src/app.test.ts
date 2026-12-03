import { describeApiContract } from "@app/api-core/testing";
import { startTestServer } from "./test/server.js";

// Runs the shared HTTP contract suite against the Express implementation.
describeApiContract("Express", (db, options) => startTestServer(db, options));
