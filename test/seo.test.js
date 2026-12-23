import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = ["index.html", "ru/index.html", "en/index.html", "security/index.html", "privacy.html"];
const canonical = (html) => html.match(/<link rel="canonical" href="([^"]+)">/)[1];
const alternates = (html) => [...html.matchAll(/<link rel="alternate" hreflang="[^"]+" href="([^"]+)">/g)].map((m) => m[1]);
const sitemap = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

describe("search metadata", () => {
  it("serves / and /ru/ as one Russian page", () => {
    assert.equal(read("ru/index.html"), read("index.html"));
  });

  it("lists in the sitemap exactly the canonical URLs", () => {
    const canonicals = new Set(pages.map((page) => canonical(read(page))));
    assert.deepEqual(new Set(sitemap), canonicals);
  });

  it("points hreflang alternates only at canonical URLs", () => {
    for (const page of pages) {
      for (const href of alternates(read(page))) {
        assert.ok(sitemap.includes(href), `${page}: ${href} is not a canonical URL`);
      }
    }
  });
});
