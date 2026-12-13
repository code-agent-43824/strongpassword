import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PURPOSE_PROFILES, estimateCrackYears } from "../src/password-core.js";
import { handleJsonRpc } from "../mcp-server.js";

// The site states the profile targets in prose; prose cannot import constants,
// so this test keeps every published copy in step with PURPOSE_PROFILES.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const profiles = Object.values(PURPOSE_PROFILES).sort((a, b) => a.level - b.level);
const years = Object.fromEntries(Object.entries(PURPOSE_PROFILES)
  .map(([name, profile]) => [name, Math.round(estimateCrackYears(profile.targetBits))]));
const lengths = profiles.map((profile) => profile.length);
const numbersIn = (text) => text.match(/\d+(\.\d+)?/g).map(Number);

test("index.md states the profile years and lengths from the code", () => {
  const markdown = read("index.md").replace(/\s+/g, " ");

  const stated = /rise through about ([\d, and]+) years/.exec(markdown)[1];
  assert.deepEqual(numbersIn(stated), profiles.map((profile) => Math.round(estimateCrackYears(profile.targetBits))));
  assert.match(markdown, new RegExp(`progress from ${Math.min(...lengths)} to ${Math.max(...lengths)}`));
  assert.match(markdown, new RegExp(`longest random default: ${PURPOSE_PROFILES.recovery.length} characters`));
});

test("the MCP FAQ states the profile bits, lengths and guess rate from the code", () => {
  const { result } = handleJsonRpc({
    jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "site://strongpassword/faq" }
  });
  const faq = result.contents[0].text.replace(/\s+/g, " ");

  const bits = /progress through ([\d., and]+) bits/.exec(faq)[1];
  assert.deepEqual(numbersIn(bits), profiles.map((profile) => profile.targetBits));
  assert.match(faq, new RegExp(`progress from ${Math.min(...lengths)} to ${Math.max(...lengths)} characters`));
  assert.match(faq, new RegExp(`to about ${years.recovery} years for recovery codes`));

  // estimateCrackYears(bits) = 2^(bits - 1) / (rate * year): recover the rate it uses.
  const rate = 2 ** 59 / (estimateCrackYears(60) * 365.25 * 24 * 60 * 60);
  assert.equal(Math.round(rate / 1e9), 10);
  assert.match(faq, /10 billion offline guesses per second/);
});

test("the pages state the profile years from the code", () => {
  const span = `${years.social}–${years.ai}`;
  for (const page of ["index.html", "ru/index.html"]) {
    const html = read(page);
    assert.match(html, new RegExp(`около ${years.disposable} лет для одноразового сервиса, ${span} лет для соцсетей и AI, около ${years.primary} лет`), page);
  }
  assert.match(read("en/index.html"),
    new RegExp(`about ${years.disposable} years for a one-time service, ${span} years for social and AI accounts, about ${years.primary} years`));
  assert.match(read("security/index.html"),
    new RegExp(`${span} лет для соцсетей и AI, ${years.primary} лет для основной почты и менеджера паролей и ${years.recovery} лет для резервного кода`));
  assert.ok(years.recovery > 100, "the pages promise over 100 years for recovery codes");
});
