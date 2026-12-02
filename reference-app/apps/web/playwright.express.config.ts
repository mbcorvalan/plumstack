import { createE2EConfig } from "./playwright.config";

// Same browser tests, but against the Express API.
export default createE2EConfig("@app/api-express");
