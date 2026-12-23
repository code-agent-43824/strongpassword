import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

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

  it("ships every image the pages and the manifest name, and short titles", () => {
    const manifest = JSON.parse(read("manifest.webmanifest"));
    const images = [
      ...manifest.icons.map((icon) => icon.src),
      ...pages.map((page) => new URL(read(page).match(/property="og:image" content="([^"]+)"/)[1]).pathname)
    ];
    for (const image of images) assert.ok(existsSync(new URL(`.${image}`, root)), image);
    for (const page of pages) assert.ok(read(page).match(/<title>(.+)<\/title>/)[1].length <= 70, page);
  });

  it("points hreflang alternates only at canonical URLs", () => {
    for (const page of pages) {
      for (const href of alternates(read(page))) {
        assert.ok(sitemap.includes(href), `${page}: ${href} is not a canonical URL`);
      }
    }
  });
});
