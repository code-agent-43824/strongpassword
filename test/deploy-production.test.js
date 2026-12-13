import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readlinkSync,
  realpathSync, rmSync, writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const script = join(root, "scripts/deploy-production.sh");
const revision = "a".repeat(40);
const realCurl = spawnSync("sh", ["-c", "command -v curl"], { encoding: "utf8" }).stdout.trim();

// A server in a temporary directory: sudo runs the command as is, systemctl only
// records calls, and curl answers for the public site and the MCP service from
// the webroot. Requests to the canary go to the real curl.
function setupServer(t, { failingTest = false, stalePublicSite = false, fixedMarkdownTokens = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "deploy-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const fixture = join(dir, "fixture");
  mkdirSync(join(fixture, "scripts"), { recursive: true });
  mkdirSync(join(fixture, "test"));
  cpSync(script, join(fixture, "scripts/deploy-production.sh"));
  cpSync(join(root, "scripts/dev-only.txt"), join(fixture, "scripts/dev-only.txt"));
  cpSync(join(root, "mcp-server.js"), join(fixture, "mcp-server.js"));
  writeFileSync(join(fixture, "index.html"), "<p>new release</p>\n");
  writeFileSync(join(fixture, "index.md"), "# New release\n\nthree more words\n");
  writeFileSync(join(fixture, "package.json"), JSON.stringify({
    type: "module",
    scripts: { check: "node --check mcp-server.js" }
  }));
  writeFileSync(join(fixture, "test/fixture.test.js"),
    `import { test } from "node:test"; test("fixture", () => { if (${failingTest}) throw new Error("red"); });\n`);

  const archive = join(dir, "release.tar.gz");
  const tar = spawnSync("tar", ["-czf", archive, "-C", fixture, "."]);
  assert.equal(tar.status, 0, String(tar.stderr));

  const siteRoot = join(dir, "www/strongpassword");
  mkdirSync(siteRoot, { recursive: true });
  writeFileSync(join(siteRoot, "index.html"), "<p>hand-copied</p>\n");
  writeFileSync(join(siteRoot, "server-only.txt"), "not in git\n");

  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "systemctl.log");
  const stubs = {
    sudo: `#!/bin/sh\n[ "$1" = -n ] && shift\nexec "$@"\n`,
    systemctl: `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1" = show ] && echo active\nexit 0\n`,
    curl: `#!/bin/sh
for arg; do url="$arg"; done
# Caddy's {file.*} placeholder: the header comes from the live webroot.
case "$*" in *text/markdown*)
  printf 'HTTP/2 200\r\nx-markdown-tokens: %s\r\n\r\n' "${fixedMarkdownTokens || `$(cat "${siteRoot}/.markdown-tokens")`}"
  exit 0 ;;
esac
case "$url" in
  https://stub.invalid/*/mcp/health) echo '{"ok":true}' ;;
  https://stub.invalid/public/) ${stalePublicSite ? "echo stale" : `cat "${siteRoot}/index.html"`} ;;
  https://stub.invalid/*) exit 22 ;;
  *) exec /usr/bin/env -u http_proxy -u HTTP_PROXY "${realCurl}" "$@" ;;
esac
`
  };
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }

  // Without this a nested `node --test` reports to the outer runner and exits 0 on failure.
  const { NODE_TEST_CONTEXT, ...parentEnv } = process.env;
  const env = {
    ...parentEnv,
    PATH: `${bin}:${process.env.PATH}`,
    NO_PROXY: "127.0.0.1,localhost",
    SITE_ROOT: siteRoot,
    RELEASES_DIR: join(dir, "www/strongpassword-releases"),
    NODE_BIN: process.execPath,
    MCP_URL: "https://stub.invalid/local",
    PUBLIC_URL: "https://stub.invalid/public"
  };
  const deploy = (rev = revision) => spawnSync("bash", [script, rev, archive], { env, encoding: "utf8" });
  return { deploy, siteRoot, releasesDir: env.RELEASES_DIR, log };
}

test("first deploy keeps the hand-copied webroot and switches to the release", (t) => {
  const { deploy, siteRoot, releasesDir, log } = setupServer(t);
  const result = deploy();

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`deployed ${revision}`));
  assert.equal(readlinkSync(siteRoot), join(releasesDir, revision));
  assert.equal(readFileSync(join(siteRoot, ".release-revision"), "utf8"), `${revision}\n`);
  assert.equal(readFileSync(join(siteRoot, ".markdown-tokens"), "utf8"), "6\n");
  assert.match(readFileSync(log, "utf8"), /restart strongpassword-mcp\.service/);
  assert.ok(existsSync(join(siteRoot, "mcp-server.js")));
  assert.ok(existsSync(join(siteRoot, "package.json")), "mcp-server.js needs it to load as a module");
  assert.equal(existsSync(join(siteRoot, "test")), false);
  assert.equal(existsSync(join(siteRoot, "scripts")), false);

  const previous = /previous=(.+)/.exec(result.stdout)[1];
  assert.match(previous, /pre-cicd-/);
  assert.equal(readFileSync(join(previous, "server-only.txt"), "utf8"), "not in git\n");
});

test("a failing check after the switch rolls back to the previous webroot", (t) => {
  const { deploy, siteRoot } = setupServer(t, { stalePublicSite: true });
  const result = deploy();

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /rollback completed/);
  assert.match(realpathSync(siteRoot), /pre-cicd-/);
  assert.equal(readFileSync(join(siteRoot, "index.html"), "utf8"), "<p>hand-copied</p>\n");
});

test("a stale x-markdown-tokens header rolls the release back", (t) => {
  const { deploy, siteRoot } = setupServer(t, { fixedMarkdownTokens: "346" });
  const result = deploy();

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /x-markdown-tokens is '346', index.md has 6 words/);
  assert.match(realpathSync(siteRoot), /pre-cicd-/);
});

test("a release whose tests fail never goes live", (t) => {
  const { deploy, siteRoot, releasesDir, log } = setupServer(t, { failingTest: true });
  const result = deploy();

  assert.notEqual(result.status, 0);
  assert.equal(readFileSync(join(siteRoot, "index.html"), "utf8"), "<p>hand-copied</p>\n");
  assert.equal(existsSync(join(releasesDir, revision)), false);
  assert.equal(existsSync(join(releasesDir, `.${revision}.staging`)), false);
  assert.equal(existsSync(log), false);
});

test("rejects a revision that is not a full SHA", (t) => {
  const { deploy } = setupServer(t);
  const result = deploy("main");

  assert.equal(result.status, 2);
  assert.match(result.stderr, /40-character/);
});

test("every development entry the deploy drops exists in the repository", () => {
  // No git here: on the server this runs in an unpacked archive.
  const devOnly = readFileSync(join(root, "scripts/dev-only.txt"), "utf8")
    .split("\n").filter((line) => line && !line.startsWith("#"));

  for (const entry of devOnly) {
    assert.ok(existsSync(join(root, entry)), `scripts/dev-only.txt lists a missing entry: ${entry}`);
  }
  for (const sitePath of ["index.html", "app.js", "src", ".well-known", "mcp-server.js", "package.json"]) {
    assert.ok(existsSync(join(root, sitePath)) && !devOnly.includes(sitePath), `${sitePath} must reach the site`);
  }
});
