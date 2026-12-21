import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");

test("robots.txt advertises the sitemap on the request origin", () => {
  const line = src.split("\n").find((l) => l.includes('pathname === "/robots.txt"'));
  assert.ok(line, "robots.txt handler exists");
  assert.match(line, /Allow: \/sitemap\.xml/);
  assert.match(line, /Sitemap: " \+ origin \+ "\/sitemap\.xml/);
  assert.match(line, /Disallow: \/dev\//);
  assert.match(line, /Disallow: \/bridge\//);
  assert.match(line, /Disallow: \/webhook\//);
});
