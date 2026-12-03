import type { Route } from "@app/api-core";

/**
 * Routes added by optional features, mounted by `app.ts` next to the contacts routes.
 * A feature registers its routes below this list (the generator appends them when the
 * feature is chosen); add your own the same way: `featureRoutes.push(myRoute)`.
 */
export const featureRoutes: Route[] = [];
