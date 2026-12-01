import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, authApi } from "../api";
import {
  ALICE,
  BOB,
  deferred,
  failure,
  fakeApi,
  reply,
  resetStores,
  session,
  signedIn,
  toastMessages,
} from "../test/fakeApi";
import { EXPIRED_MESSAGE, useAuthStore } from "./authStore";

const state = () => useAuthStore.getState();
const REFRESH = "POST /auth/refresh/";
const ME = "GET /me/";
const unauthorized = () => failure(401, "token_not_valid");
const expired = () => failure(401, "session_expired");

beforeEach(resetStores);
afterEach(() => vi.unstubAllGlobals());

describe("restoring a session on page load", () => {
  it("logs in when the refresh cookie works", async () => {
    fakeApi({ [REFRESH]: () => reply(200, session("a1")) });
    await state().restore();
    expect(state()).toMatchObject({ status: "authenticated", user: ALICE, accessToken: "a1" });
  });

  it("is anonymous, silently, when there is no cookie", async () => {
    fakeApi({ [REFRESH]: () => reply(204) });
    await state().restore();
    expect(state().status).toBe("anonymous");
    expect(toastMessages()).toEqual([]);
  });

  it("says the session expired, once, when the cookie is no longer accepted", async () => {
    fakeApi({ [REFRESH]: expired });
    await Promise.all([state().restore(), state().restore()]);
    expect(state()).toMatchObject({ status: "anonymous", signedOut: false });
    expect(toastMessages()).toEqual([EXPIRED_MESSAGE]);
  });

  it.each([
    ["the server errors", () => reply(500)],
    ["the request is throttled", () => failure(429, "throttled")],
    ["the network is down", () => Promise.reject(new TypeError("offline"))],
    ["the proxy serves a web page", () => new Response("<!doctype html>", { status: 200 })],
  ])("doesn't claim to be logged out when %s", async (_, handler) => {
    fakeApi({ [REFRESH]: handler });
    await state().restore();
    expect(state().status).toBe("unavailable");
  });

  it("shares one request between simultaneous callers", async () => {
    const server = fakeApi({ [REFRESH]: () => reply(200, session("a1")) });
    await Promise.all([state().restore(), state().restore()]);
    expect(server.count(REFRESH)).toBe(1);
    expect(state().status).toBe("authenticated");
  });
});

describe("tokens", () => {
  it("sends the access token and the CSRF header", async () => {
    signedIn("a1");
    const server = fakeApi({ [ME]: () => reply(200, ALICE) });
    await authApi.me();
    expect(server.calls[0].headers).toMatchObject({
      Authorization: "Bearer a1",
      "X-Requested-With": "flashcards-web",
    });
  });

  it("never writes tokens to browser storage", async () => {
    fakeApi({ "POST /auth/login/": () => reply(200, session("secret-access")) });
    await state().login({ email: ALICE.email, password: "pw" });
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("secret-access");
    expect(document.cookie).not.toContain("secret-access");
  });

  it("login sends no access token, and a wrong password never triggers a refresh", async () => {
    signedIn("old");
    const server = fakeApi({
      "POST /auth/login/": () => failure(401, "invalid_credentials"),
    });
    const error = (await state()
      .login({ email: ALICE.email, password: "nope" })
      .catch((e: unknown) => e)) as ApiError;
    expect(error.message).toMatch(/email or password/i);
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0].headers).not.toHaveProperty("Authorization");
  });
});

describe("401 interceptor", () => {
  it("refreshes once and replays the request with the new token", async () => {
    signedIn("old");
    const server = fakeApi({
      [ME]: [unauthorized, () => reply(200, ALICE)],
      [REFRESH]: () => reply(200, session("new")),
    });
    await expect(authApi.me()).resolves.toEqual(ALICE);
    expect(server.calls.map((c) => c.route)).toEqual([ME, REFRESH, ME]);
    expect(server.calls[2].headers.Authorization).toBe("Bearer new");
  });

  it("uses one refresh for several requests that fail together", async () => {
    signedIn("old");
    const answer = (init: RequestInit) =>
      (init.headers as Record<string, string>).Authorization === "Bearer new"
        ? reply(200, ALICE)
        : unauthorized();
    const server = fakeApi({ [ME]: answer, [REFRESH]: () => reply(200, session("new")) });
    await Promise.all([authApi.me(), authApi.me(), authApi.me()]);
    expect(server.count(REFRESH)).toBe(1);
  });

  it("replays at most once", async () => {
    signedIn("old");
    const server = fakeApi({ [ME]: unauthorized, [REFRESH]: () => reply(200, session("new")) });
    await expect(authApi.me()).rejects.toMatchObject({ status: 401 });
    expect(server.count(ME)).toBe(2);
    expect(server.count(REFRESH)).toBe(1);
  });

  it.each([
    ["rejected", expired],
    ["gone", () => reply(204)],
  ])("ends the session with a single message when the refresh cookie is %s", async (_, handler) => {
    signedIn("old");
    fakeApi({ [ME]: unauthorized, [REFRESH]: handler });
    const results = await Promise.allSettled([authApi.me(), authApi.me()]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(state()).toMatchObject({ status: "anonymous", accessToken: null, signedOut: false });
    expect(toastMessages()).toEqual([EXPIRED_MESSAGE]);
  });

  it("keeps the session if the refresh itself can't reach the server", async () => {
    signedIn("old");
    fakeApi({ [ME]: unauthorized, [REFRESH]: () => reply(503) });
    await expect(authApi.me()).rejects.toMatchObject({ status: 503 });
    expect(state().status).toBe("authenticated");
  });

  it("never replays one account's request as another account", async () => {
    signedIn("old", ALICE);
    const server = fakeApi({
      "POST /things/": unauthorized,
      [REFRESH]: () => reply(200, session("bobs", BOB)),
    });
    await expect(api.post("/things/", {})).rejects.toMatchObject({ status: 401 });
    expect(server.count("POST /things/")).toBe(1);
    expect(state().user).toEqual(BOB);
  });
});

describe("logout", () => {
  it("clears the session", async () => {
    signedIn();
    fakeApi({ "POST /auth/logout/": () => reply(204) });
    await state().logout();
    expect(state()).toMatchObject({ status: "anonymous", accessToken: null, signedOut: true });
  });

  it("stays logged in if the server couldn't be told", async () => {
    signedIn();
    fakeApi({ "POST /auth/logout/": () => reply(500) });
    await expect(state().logout()).rejects.toMatchObject({ status: 500 });
    expect(state().status).toBe("authenticated");
  });

  it("waits for a refresh in flight, so the refresh can't sign the user back in", async () => {
    signedIn("old");
    const slow = deferred();
    const server = fakeApi({
      [ME]: unauthorized,
      [REFRESH]: slow.handler,
      "POST /auth/logout/": () => reply(204),
    });
    const request = authApi.me().catch(() => undefined);
    await waitFor(() => expect(server.count(REFRESH)).toBe(1));
    const loggingOut = state().logout();
    expect(server.count("POST /auth/logout/")).toBe(0);
    slow.release(reply(200, session("new")));
    await Promise.all([request, loggingOut]);
    expect(state()).toMatchObject({ status: "anonymous", accessToken: null });
    expect(toastMessages()).toEqual([]);
  });

  it("in one tab logs out the others", async () => {
    signedIn();
    const otherTab = new BroadcastChannel("flashcards-auth");
    otherTab.postMessage("signed-out");
    await waitFor(() => expect(state().status).toBe("anonymous"));
    expect(toastMessages()).toEqual(["You logged out in another tab."]);
    otherTab.close();
  });
});
