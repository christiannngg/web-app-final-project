// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";

/**
 * Sprint 6 audit: contrast.test.ts checks a list of colour pairs by hand. This one reads every
 * stylesheet, so a new rule with an unreadable pair fails here without anyone remembering to add it.
 */
const root = resolve(__dirname, "..");
const tokensCss = readFileSync(join(root, "styles/tokens.css"), "utf8");
const tokens: Record<string, string> = {};
for (const m of tokensCss.matchAll(/--(color-[\w-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[m[1]] = m[2];

function stylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return name.endsWith(".css") && name !== "tokens.css" ? [path] : [];
  });
}

interface Use {
  file: string;
  selector: string;
  text: string;
  background: string | null;
}

const uses: Use[] = [];
for (const file of stylesheets(root)) {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = rule[2];
    const text = /(?:^|[;\s])color:\s*var\(--(color-[\w-]+)\)/.exec(body)?.[1];
    if (!text) continue;
    const background = /background(?:-color)?:\s*var\(--(color-[\w-]+)\)/.exec(body)?.[1] ?? null;
    uses.push({ file: file.replace(root + "/", ""), selector: rule[1].trim(), text, background });
  }
}

describe("every colour used for text in a stylesheet is readable", () => {
  it("found the stylesheets", () => {
    expect(uses.length).toBeGreaterThan(20);
  });

  it("only uses colour tokens that exist", () => {
    const unknown = uses.flatMap((u) => [u.text, u.background]).filter((t) => t && !tokens[t]);
    expect(unknown).toEqual([]);
  });

  it.each(uses.map((u) => [`${u.file} ${u.selector}`, u] as const))("%s", (_name, use) => {
    // With its own background, check that pair. Otherwise the text sits on the page or on a
    // surface, so it must work on both.
    const backgrounds = use.background ? [use.background] : ["color-bg", "color-surface"];
    for (const background of backgrounds) {
      expect(
        contrastRatio(tokens[use.text], tokens[background]),
        `${use.text} on ${background}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
