// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import middleware, { config } from "./middleware";

const API = "https://web-app-final-project-production.up.railway.app";

/** Reads back what the middleware asked Vercel to send upstream. */
function proxy(path: string, headers: Record<string, string> = {}) {
  const res = middleware(new Request(`https://app.example.com${path}`, { headers }));
  const upstream = (name: string) => res.headers.get(`x-middleware-request-${name}`);
  return { target: res.headers.get("x-middleware-rewrite"), upstream };
}

afterEach(() => vi.unstubAllEnvs());

describe("api proxy middleware", () => {
  it("only runs for API paths", () => {
    const matcher = new RegExp(`^${config.matcher}$`);
    expect(matcher.test("/api/auth/login/")).toBe(true);
    expect(matcher.test("/login")).toBe(false);
    expect(matcher.test("/assets/index.js")).toBe(false);
  });

  it("keeps the path, trailing slash and query string", () => {
    expect(proxy("/api/auth/login/").target).toBe(`${API}/api/auth/login/`);
    expect(proxy("/api/health/?x=1").target).toBe(`${API}/api/health/?x=1`);
  });

  it("cannot be pointed at another host by the request path", () => {
    expect(new URL(proxy("/api//evil.example.com/").target!).origin).toBe(API);
  });

  it("forwards the headers the API relies on", () => {
    const { upstream } = proxy("/api/auth/refresh/", {
      cookie: "flashcards_refresh=abc",
      origin: "https://app.example.com",
      authorization: "Bearer t",
      "x-requested-with": "flashcards-web",
    });
    expect(upstream("cookie")).toBe("flashcards_refresh=abc");
    expect(upstream("origin")).toBe("https://app.example.com");
    expect(upstream("authorization")).toBe("Bearer t");
    expect(upstream("x-requested-with")).toBe("flashcards-web");
    expect(upstream("host")).toBeNull();
  });

  it("sends the secret with the visitor's real IP", () => {
    vi.stubEnv("PROXY_SHARED_SECRET", "s3cret");
    const { upstream } = proxy("/api/me/", {
      "x-real-ip": "203.0.113.7",
      "x-client-ip": "1.1.1.1",
      "x-origin-secret": "guess",
    });
    expect(upstream("x-origin-secret")).toBe("s3cret");
    expect(upstream("x-client-ip")).toBe("203.0.113.7");
  });

  it("strips spoofed proxy headers when no secret is configured", () => {
    vi.stubEnv("PROXY_SHARED_SECRET", "");
    const { upstream } = proxy("/api/me/", {
      "x-real-ip": "203.0.113.7",
      "x-client-ip": "1.1.1.1",
      "x-origin-secret": "guess",
    });
    expect(upstream("x-origin-secret")).toBeNull();
    expect(upstream("x-client-ip")).toBeNull();
  });
});
