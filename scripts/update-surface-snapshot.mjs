#!/usr/bin/env node
// Regenerate scripts/fixtures/hosted-surface.json from the live public server
// card. Run it (`npm run snapshot:update`) when the nightly reports a tool
// surface change that is intended, and commit the result.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizeSurface } from "./hosted-surface.mjs";

const HOSTED_URL = process.env.MC_MCP_HOSTED_URL ?? "https://vm.massedcompute.com/api/mcp";
const res = await fetch(HOSTED_URL, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
if (!res.ok) {
  console.error(`[snapshot] server card returned HTTP ${res.status}; snapshot not updated.`);
  process.exit(1);
}
const surface = normalizeSurface(await res.json());
if (surface.length === 0) {
  console.error("[snapshot] server card lists no tools; snapshot not updated.");
  process.exit(1);
}
const path = fileURLToPath(new URL("./fixtures/hosted-surface.json", import.meta.url));
writeFileSync(path, `${JSON.stringify(surface, null, 2)}\n`);
console.log(`[snapshot] wrote ${surface.length} tools to ${path}`);
