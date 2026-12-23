import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

// Serves the repository the way Caddy serves a release.
async function check(t, { broken = [] } = {}) {
  const server = createServer((request, response) => {
    let file = new URL(`.${request.url}`, root);
    if (request.url === "/mcp/health") {
      response.writeHead(broken.includes(request.url) ? 502 : 200).end('{"ok":true}');
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = new URL("index.html", file);
    if (broken.includes(request.url) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  return new Promise((resolve) => {
    execFile("bash", [fileURLToPath(new URL("scripts/check-live.sh", root)), `http://127.0.0.1:${server.address().port}`],
      { env: { ...process.env, RETRY_DELAY: "0", NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" } },
      (error, stdout) => resolve({ status: error?.code ?? 0, stdout }));
  });
}

test("the live check passes when every address answers", async (t) => {
  const { status, stdout } = await check(t);
  assert.equal(status, 0, stdout);
});

test("the live check names each address that does not answer", async (t) => {
  const { status, stdout } = await check(t, { broken: ["/", "/mcp/health"] });
  assert.equal(status, 1);
  assert.deepEqual(stdout.trim().split("\n").map((line) => line.split(":")[0]), ["/", "/mcp/health"]);
});
