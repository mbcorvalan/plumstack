import type { Route } from "@app/api-core";

/**
 * Every route besides /api/health, mounted by `app.ts` (Fastify or Express, it doesn't matter).
 * A route is a framework-free object (see `packages/api-core/src/routes.ts`); add yours here:
 *
 *   import { thingRoutes } from "@app/api-core";
 *   featureRoutes.push(...thingRoutes);
 *
 * Generated features register theirs below this list the same way.
 */
export const featureRoutes: Route[] = [];
