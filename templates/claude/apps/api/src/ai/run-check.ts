// Entry point of `pnpm ai:check` (reads .env through the script's --env-file-if-exists flag).
import { runAiCheck } from "./check.js";

process.exitCode = await runAiCheck();
