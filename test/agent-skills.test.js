import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const index = JSON.parse(readFileSync(new URL(".well-known/agent-skills/index.json", root), "utf8"));

describe("agent skills discovery", () => {
  it("publishes the SHA-256 of each skill file as it is in the repository", () => {
    assert.ok(index.skills.length > 0);
    for (const skill of index.skills) {
      const { pathname } = new URL(skill.url);
      const bytes = readFileSync(new URL(`.${pathname}`, root));
      const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
      assert.equal(skill.digest, digest, `${pathname} changed without its digest`);
    }
  });
});
