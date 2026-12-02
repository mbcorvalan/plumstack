import { z } from "zod";

/** Body of `GET /api/health`: 200 with "ok", or 503 with "unavailable". */
export const HealthResponse = z.object({
  status: z.enum(["ok", "unavailable"]),
  database: z.enum(["up", "down"]),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
