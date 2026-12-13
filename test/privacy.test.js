import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Roadmap stage 3: goals and passwords never reach requests, logs, storage or URLs.
// A static check of the browser code: it cannot prove the absence of every leak,
// but it fails as soon as one of these channels appears in the code.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const browserCode = ["app.js", "src/password-core.js"];
const pages = ["index.html", "ru/index.html", "en/index.html", "security/index.html", "privacy.html"];

const channels = {
  network: /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|new\s+Image\s*\(/,
  storage: /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./,
  // Switching language navigates to a fixed page (location.assign in setLanguage), so only
  // the URL parts that could carry data are banned: query, hash, history state and href.
  url: /history\.(pushState|replaceState)|location\.(hash|search|href)\s*=|URLSearchParams/,
  logging: /console\./
};

test("browser code opens no network, storage, URL or logging channel", () => {
  for (const file of browserCode) {
    const source = read(file);
    for (const [channel, pattern] of Object.entries(channels)) {
      assert.doesNotMatch(source, pattern, `${file} uses a ${channel} channel`);
    }
  }
});

test("pages load only the site's own script", () => {
  for (const page of pages) {
    const scripts = [...read(page).matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag);
    for (const tag of scripts) {
      assert.ok(!/src=/.test(tag) || /src="\/app\.js"/.test(tag), `${page}: ${tag}`);
    }
  }
});
