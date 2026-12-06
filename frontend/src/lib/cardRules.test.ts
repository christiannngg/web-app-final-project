import { describe, expect, it } from "vitest";

import { parseBulk, SIDE_MAX } from "./cardRules";

describe("parseBulk", () => {
  it("reads front, back and an optional hint, skipping blank lines", () => {
    expect(parseBulk("cat | gato\r\n\n  dog|perro| barks \n")).toEqual({
      cards: [
        { front: "cat", back: "gato", hint: "" },
        { front: "dog", back: "perro", hint: "barks" },
      ],
      errors: [],
    });
  });

  it("splits spreadsheet rows on tabs, so they may contain |", () => {
    expect(parseBulk("a | b\tc\t\nd\te").cards).toEqual([
      { front: "a | b", back: "c", hint: "" },
      { front: "d", back: "e", hint: "" },
    ]);
  });

  it("reports every bad line by its number", () => {
    const text = ["ok | yes", "no separator", "", "a|b|c|d", " | back", "front |"].join("\n");

    expect(parseBulk(text).errors).toEqual([
      "Line 2: Separate the front and back with | or a tab.",
      "Line 4: Too many parts. Use front | back | hint.",
      "Line 5: Write the front of the card.",
      "Line 6: Write the back of the card.",
    ]);
  });

  it("enforces the length limit", () => {
    expect(parseBulk(`${"x".repeat(SIDE_MAX + 1)} | b`).errors).toHaveLength(1);
  });
});
