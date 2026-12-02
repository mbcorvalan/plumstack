import type { FastifyInstance } from "fastify";
import type { HealthResponse } from "@app/contracts";
import { pingDatabase, type Database } from "@app/database";

export function registerHealthRoutes(app: FastifyInstance, db: Database): void {
  app.get("/api/health", async (_request, reply) => {
    const databaseUp = await pingDatabase(db);

    const body: HealthResponse = databaseUp
      ? { status: "ok", database: "up" }
      : { status: "unavailable", database: "down" };

    return reply.code(databaseUp ? 200 : 503).send(body);
  });
}
