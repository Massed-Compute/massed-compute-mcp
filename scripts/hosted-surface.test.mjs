// Tests for the hosted tool-surface snapshot (MCDEV-650). Zero-dependency:
// run with `node --test scripts/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { diffSurface, normalizeSurface } from "./hosted-surface.mjs";

const SNAPSHOT = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/hosted-surface.json", import.meta.url)), "utf8"),
);
const clone = (v) => JSON.parse(JSON.stringify(v));
const cardFrom = (tools) => ({ server: { name: "test" }, protocol: { version: "2025-06-18" }, tools });

test("the committed snapshot is already normalized", () => {
  assert.deepEqual(normalizeSurface(cardFrom(SNAPSHOT)), SNAPSHOT);
  assert.ok(SNAPSHOT.length > 0);
});

test("an identical card gives no diff, whatever the tool or key order", () => {
  const shuffled = clone(SNAPSHOT)
    .reverse()
    .map((t) => Object.fromEntries(Object.entries(t).reverse()));
  assert.deepEqual(diffSurface(SNAPSHOT, normalizeSurface(cardFrom(shuffled))), []);
});

test("fields outside the verified surface are ignored", () => {
  const tools = clone(SNAPSHOT).map((t) => ({ ...t, inputSchema: { type: "object" }, extra: 1 }));
  assert.deepEqual(diffSurface(SNAPSHOT, normalizeSurface(cardFrom(tools))), []);
});

test("a changed description is reported", () => {
  const tools = clone(SNAPSHOT);
  tools[0].description += " (changed)";
  const diff = diffSurface(SNAPSHOT, normalizeSurface(cardFrom(tools)));
  assert.equal(diff.length, 1);
  assert.match(diff[0], new RegExp(`${tools[0].name}.*description`));
});

test("a flipped destructiveHint is reported", () => {
  const tools = clone(SNAPSHOT);
  tools[0].annotations.destructiveHint = !tools[0].annotations.destructiveHint;
  const diff = diffSurface(SNAPSHOT, normalizeSurface(cardFrom(tools)));
  assert.equal(diff.length, 1);
  assert.match(diff[0], /annotations\.destructiveHint/);
});

test("a changed requiredReadonly is reported", () => {
  const tools = clone(SNAPSHOT);
  tools[0].requiredReadonly = tools[0].requiredReadonly === 1 ? 0 : 1;
  assert.match(diffSurface(SNAPSHOT, normalizeSurface(cardFrom(tools)))[0], /requiredReadonly/);
});

test("added and removed tools are reported", () => {
  const tools = clone(SNAPSHOT);
  const removed = tools.pop();
  tools.push({ name: "zz_new_tool", title: "New", description: "d", requiredReadonly: 1, annotations: {} });
  const diff = diffSurface(SNAPSHOT, normalizeSurface(cardFrom(tools)));
  assert.ok(diff.some((d) => d.includes("added") && d.includes("zz_new_tool")));
  assert.ok(diff.some((d) => d.includes("removed") && d.includes(removed.name)));
});

// End to end: run smoke-test.mjs against a local stand-in for the hosted endpoint.
const runSmoke = (tools) =>
  new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      if (req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(cardFrom(tools)));
        return;
      }
      req.resume();
      res.writeHead(401, { "WWW-Authenticate": 'Bearer resource_metadata="http://x/.well-known/oauth"' });
      res.end();
    });
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}/api/mcp`;
      const child = spawn(process.execPath, [fileURLToPath(new URL("./smoke-test.mjs", import.meta.url))], {
        env: { ...process.env, MC_MCP_HOSTED_URL: url },
      });
      let out = "";
      child.stdout.on("data", (c) => (out += c));
      child.stderr.on("data", (c) => (out += c));
      child.on("error", reject);
      child.on("close", (code) => server.close(() => resolve({ code, out })));
    });
  });

test("smoke-test exits 0 when the live surface matches the snapshot", async () => {
  const { code, out } = await runSmoke(clone(SNAPSHOT));
  assert.equal(code, 0, out);
  assert.match(out, /matches the snapshot/);
});

for (const [label, mutate] of [
  ["a changed description", (t) => (t[0].description += "!")],
  ["a flipped destructiveHint", (t) => (t[0].annotations.destructiveHint = !t[0].annotations.destructiveHint)],
  ["an added tool", (t) => t.push({ name: "zz_new_tool", title: "n", description: "d", requiredReadonly: 1, annotations: {} })],
  ["a removed tool", (t) => t.pop()],
]) {
  test(`smoke-test exits 2 on ${label}, still runs the POST check, and prints the change`, async () => {
    const tools = clone(SNAPSHOT);
    mutate(tools);
    const { code, out } = await runSmoke(tools);
    assert.equal(code, 2, out);
    assert.match(out, /differs from the snapshot/);
    assert.match(out, /correctly rejected with 401/);
  });
}
