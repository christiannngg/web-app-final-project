import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ApiError } from ".";

function mockFetch(status: number, body?: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("returns parsed JSON on success", async () => {
    mockFetch(200, { status: "ok" });
    await expect(api.get("/health/")).resolves.toEqual({ status: "ok" });
  });

  it.each([
    [400, /isn't valid/i],
    [401, /log in/i],
    [403, /permission/i],
    [404, /couldn't find/i],
    [500, /our side/i],
    [503, /our side/i],
  ])("maps %i to a friendly message", async (status, pattern) => {
    mockFetch(status);
    const err = await api.get("/x/").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(status);
    expect((err as ApiError).message).toMatch(pattern);
  });

  it("keeps field errors from a 400 for inline display", async () => {
    mockFetch(400, { error: { code: "invalid", fields: { title: ["Too short."] } } });
    const err = (await api.post("/decks/", {}).catch((e: unknown) => e)) as ApiError;
    expect(err.fields).toEqual({ title: ["Too short."] });
  });

  it("turns a network failure into status 0 with a friendly message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = (await api.get("/x/").catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/reach the server/i);
  });

  it("never leaks a raw server message", async () => {
    mockFetch(500, { error: { message: "Traceback: secret stuff" } });
    const err = (await api.get("/x/").catch((e: unknown) => e)) as ApiError;
    expect(err.message).not.toMatch(/traceback/i);
  });

  it("sends JSON bodies with a JSON content type", async () => {
    mockFetch(200, {});
    await api.post("/x/", { a: 1 });
    const init = vi.mocked(fetch).mock.calls[0][1]!;
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toHaveProperty("Content-Type", "application/json");
  });

  it("sends a FormData body untouched and leaves the content type to the browser", async () => {
    mockFetch(200, {});
    const form = new FormData();
    form.append("avatar", new File(["x"], "me.png", { type: "image/png" }));

    await api.put("/me/avatar/", form);

    const init = vi.mocked(fetch).mock.calls[0][1]!;
    expect(init.body).toBe(form); // not JSON.stringify(form), which would send "{}"
    expect(init.headers).not.toHaveProperty("Content-Type"); // the boundary must come from fetch
  });

  it("can return a file instead of JSON, and still reports errors in the usual way", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    );

    const file = await api.get<Blob>("/me/avatar/", { responseType: "blob" });
    expect(file.size).toBe(3);
    const err = (await api
      .get("/me/avatar/", { responseType: "blob" })
      .catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(404);
  });
});
