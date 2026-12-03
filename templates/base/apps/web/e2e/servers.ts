/**
 * Extra environment variables for the API server Playwright starts (see playwright.config.ts).
 * Optional features add theirs below this object (the generator appends them when the
 * feature is chosen), e.g. to point the API at a fake external service during E2E tests.
 */
export const extraApiEnv: Record<string, string> = {
  // Tests seed data quickly from one address; the rate limit has its own API tests.
  RATE_LIMIT_PER_MINUTE: "0",
};
