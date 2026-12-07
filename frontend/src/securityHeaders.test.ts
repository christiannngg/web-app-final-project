// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { SECURITY_HEADERS } from "../middleware";

interface Rule {
  source: string;
  headers: { key: string; value: string }[];
}
const vercel = JSON.parse(readFileSync(resolve(__dirname, "../vercel.json"), "utf8")) as {
  headers: Rule[];
};
const everyPage = Object.fromEntries(
  vercel.headers.find((rule) => rule.source === "/(.*)")!.headers.map((h) => [h.key, h.value]),
);

describe("security headers", () => {
  it("are sent with every page", () => {
    for (const key of [
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Strict-Transport-Security",
      "Content-Security-Policy",
      "Permissions-Policy",
    ]) {
      expect(everyPage[key], key).toBeTruthy();
    }
    expect(everyPage["X-Content-Type-Options"]).toBe("nosniff");
    expect(everyPage["X-Frame-Options"]).toBe("DENY");
  });

  it("keep the policy free of script and style loopholes", () => {
    const csp = everyPage["Content-Security-Policy"];
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*|http:/);
    for (const rule of ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'"]) {
      expect(csp).toContain(rule);
    }
    expect(csp).toMatch(/script-src 'self'(;|$)/);
  });

  it("ask browsers to use HTTPS for a long time", () => {
    const maxAge = Number(/max-age=(\d+)/.exec(everyPage["Strict-Transport-Security"])?.[1]);
    expect(maxAge).toBeGreaterThanOrEqual(31536000);
  });

  it("match what the middleware adds to the pages it builds itself", () => {
    expect(SECURITY_HEADERS).toEqual(everyPage);
  });
});
