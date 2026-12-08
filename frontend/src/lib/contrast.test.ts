import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";

// Read the real tokens file so the test fails if someone changes a colour to something unreadable.
const css = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");
const tokens: Record<string, string> = {};
for (const m of css.matchAll(/--(color-[\w-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[m[1]] = m[2];

// [foreground token, background token]: every text/background pairing used in the UI
const TEXT_PAIRS: [string, string][] = [
  ["color-text", "color-bg"],
  ["color-text", "color-surface"],
  ["color-text-muted", "color-bg"],
  ["color-text-muted", "color-surface"],
  ["color-primary", "color-bg"],
  ["color-primary", "color-surface"],
  ["color-primary", "color-info-bg"],
  ["color-on-primary", "color-primary"],
  ["color-on-primary", "color-primary-hover"],
  ["color-on-primary", "color-error-text"],
  ["color-success-text", "color-success-bg"],
  ["color-error-text", "color-error-bg"],
  ["color-info-text", "color-info-bg"],
  ["color-text", "color-card"],
  ["color-text-muted", "color-card"],
  ["color-text", "color-accent"],
  ["color-text", "color-accent-soft"],
  ["color-text-muted", "color-accent-soft"],
  ...["blue", "pink", "green"].flatMap((hue): [string, string][] => [
    ["color-text", `color-pastel-${hue}`],
    ["color-text-muted", `color-tint-${hue}`],
  ]),
];

describe("design token contrast (WCAG AA)", () => {
  it("parsed the tokens", () => {
    expect(Object.keys(tokens).length).toBeGreaterThan(10);
  });

  it.each(TEXT_PAIRS)("%s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["color-bg", "color-card"])("form/UI borders are at least 3:1 against %s", (bg) => {
    expect(contrastRatio(tokens["color-border"], tokens[bg])).toBeGreaterThanOrEqual(3);
  });
});
