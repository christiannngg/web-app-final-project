// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import middleware, { config } from "./middleware";

const API = "https://web-app-final-project-production.up.railway.app";

/** Reads back what the middleware asked Vercel to send upstream. */
function proxy(path: string, headers: Record<string, string> = {}) {
  const res = middleware(new Request(`https://app.example.com${path}`, { headers })) as Response;
  const upstream = (name: string) => res.headers.get(`x-middleware-request-${name}`);
  return { target: res.headers.get("x-middleware-rewrite"), upstream };
}

afterEach(() => vi.unstubAllEnvs());

describe("api proxy middleware", () => {
  it("only runs for API paths", () => {
    const [api] = config.matcher.map((m) => new RegExp(`^${m}$`));
    expect(api.test("/api/auth/login/")).toBe(true);
    expect(api.test("/login")).toBe(false);
    expect(api.test("/assets/index.js")).toBe(false);
    expect(config.matcher).toContain("/s/:slug");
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

describe("shared deck previews", () => {
  const PAGE =
    "<!doctype html><html><head><title>Flashcards</title></head><body><div id=root></div></body></html>";
  const slug = "abcDEF123456";
  const deck = {
    title: "Spanish <basics> & more",
    description: 'Say "hola"',
    author: "Ana",
    card_count: 2,
  };

  function stubFetch(over: { page?: Response; deck?: Response } = {}) {
    const calls: { url: string; headers: Headers }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.endsWith("/index.html")) return over.page ?? new Response(PAGE);
      return over.deck ?? new Response(JSON.stringify(deck), { status: 200 });
    });
    return calls;
  }
  const visit = async (path = `/s/${slug}`, headers: Record<string, string> = {}) =>
    (await middleware(new Request(`https://app.example.com${path}`, { headers }))) as Response;

  it("writes the deck's title and description into the page, escaped", async () => {
    stubFetch();

    const res = await visit();
    const html = await res.text();

    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(html).toContain('<meta property="og:title" content="Spanish &lt;basics&gt; &amp; more">');
    expect(html).toContain('<meta property="og:description" content="Say &quot;hola&quot;">');
    expect(html).toContain(`<meta property="og:url" content="https://app.example.com/s/${slug}">`);
    expect(html).toContain("<title>Spanish &lt;basics&gt; &amp; more · Flashcards</title>");
    expect(html).not.toContain("<basics>");
  });

  it("describes a deck without a description by its size and author", async () => {
    vi.stubGlobal("fetch", async (input: string | URL) =>
      String(input).endsWith("/index.html")
        ? new Response(PAGE)
        : new Response(JSON.stringify({ ...deck, description: "" })),
    );

    expect(await (await visit()).text()).toContain("2 cards shared by Ana");
  });

  it("never sends the visitor's cookies or login to the API", async () => {
    vi.stubEnv("PROXY_SHARED_SECRET", "s3cret");
    const calls = stubFetch();

    await visit(`/s/${slug}`, {
      cookie: "flashcards_refresh=abc",
      authorization: "Bearer t",
      "x-real-ip": "203.0.113.7",
    });

    const api = calls.find((c) => c.url.includes("/api/decks/shared/"))!;
    expect(api.url).toBe(`${API}/api/decks/shared/${slug}/`);
    expect(api.headers.get("cookie")).toBeNull();
    expect(api.headers.get("authorization")).toBeNull();
    expect(api.headers.get("x-client-ip")).toBe("203.0.113.7");
  });

  it("falls back to the normal page when the deck isn't public, or anything fails", async () => {
    stubFetch({ deck: new Response("{}", { status: 404 }) });
    const missing = await visit();
    expect(missing.headers.get("x-middleware-next")).toBe("1");

    vi.stubGlobal("fetch", async () => {
      throw new Error("network down");
    });
    expect((await visit()).headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores paths that aren't a plausible link", async () => {
    stubFetch();

    for (const path of ["/s/short", "/s/../etc/passwd", `/s/${slug}/extra`, "/s/ab%00cdefghij"]) {
      const res = (await middleware(new Request(`https://app.example.com${path}`))) as Response;
      expect(res.headers.get("x-middleware-next"), path).toBe("1");
      expect(res.headers.get("x-middleware-rewrite"), path).toBeNull();
    }
  });
});
