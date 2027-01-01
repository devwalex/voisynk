// Reads apps/web/dist (npm test builds first) and checks what every page promises (spec §3, §4, §8).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { facts } from "../src/data/facts";

const dist = new URL("../dist/", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(dist, p), "utf8");
const PAGES = { "/": "index.html", "/help/": "help/index.html", "/changelog/": "changelog/index.html", "/privacy/": "privacy/index.html", "/404.html": "404.html" };

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesIn(join(dir, f)).map((g) => join(f, g)) : [f]));
}
const ids = (html: string) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

describe("the built site", () => {
  it("has every page", () => {
    for (const file of Object.values(PAGES)) expect(existsSync(join(dist, file)), file).toBe(true);
  });

  it("shows the facts", () => {
    const home = read("index.html");
    expect(home).toContain(`href="${facts.download}"`);
    expect(home).toContain(facts.macos);
    expect(home).toContain(facts.chip);
    expect(read("help/index.html")).toContain(facts.uninstallCommand);
    expect(read("changelog/index.html")).toContain(facts.version);
  });

  it("links only to pages and places that exist", () => {
    const broken: string[] = [];
    for (const [route, file] of Object.entries(PAGES)) {
      const html = read(file);
      for (const [, href] of html.matchAll(/\shref="([^"]+)"/g)) {
        if (/^(https?:|mailto:)/.test(href)) continue;
        const [path, hash] = href.split("#");
        const targetFile = path === "" ? file : path.endsWith("/") ? join(path.slice(1), "index.html") : path.slice(1);
        if (!existsSync(join(dist, targetFile))) { broken.push(`${route} → ${href}`); continue; }
        if (hash && !ids(read(targetFile)).has(hash)) broken.push(`${route} → ${href} (no #${hash})`);
      }
    }
    expect(broken).toEqual([]);
  });

  // The built pages load nothing from another site. Cloudflare Pages adds its Web Analytics beacon when it serves
  // them (switched on in the Pages project, not in this code); the Privacy page says so.
  it("asks nothing of another site until the visitor acts", () => {
    const outside: string[] = [];
    for (const file of filesIn(dist).filter((f) => /\.(html|css)$/.test(f))) {
      const text = read(file);
      const loads = [
        ...[...text.matchAll(/<(?:script|img|iframe|source|video|audio)\b[^>]*\ssrc="(https?:[^"]+)"/g)].map((m) => m[1]),
        ...[...text.matchAll(/<link\b[^>]*>/g)]
          .map((m) => m[0])
          .filter((tag) => !/\srel="canonical"/.test(tag)) // the canonical address is a name, not a fetch
          .map((tag) => /\shref="(https?:[^"]+)"/.exec(tag)?.[1])
          .filter((url): url is string => Boolean(url)),
        ...[...text.matchAll(/url\(\s*["']?(https?:[^"')]+)/g)].map((m) => m[1]),
      ];
      for (const url of loads) outside.push(`${file}: ${url}`);
      if (/<iframe\b/.test(text)) outside.push(`${file}: an iframe in the page`);
    }
    expect(outside).toEqual([]);
  });

  it("keeps the mockup's leftovers and old words out", () => {
    for (const file of Object.values(PAGES)) {
      const html = read(file);
      expect(html, file).not.toContain("Mockup only");
      expect(html, file).not.toContain("Open Anyway");
      expect(html, file).not.toMatch(/\bBin\b/);
      expect(html, file).not.toContain("Launch at login");
      expect(html, file).not.toContain('class="todo"');
    }
  });

  it("gives every page one h1 and no skipped heading levels", () => {
    for (const file of Object.values(PAGES)) {
      const levels = [...read(file).matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
      expect(levels.filter((l) => l === 1).length, file).toBe(1);
      levels.forEach((l, i) => { if (i > 0) expect(l - levels[i - 1], `${file}: h${levels[i - 1]} → h${l}`).toBeLessThanOrEqual(1); });
    }
  });
});
