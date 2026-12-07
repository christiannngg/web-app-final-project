import { vi } from "vitest";

import type { Session, User } from "../api";
import { useAuthStore } from "../stores/authStore";
import { useToastStore } from "../stores/toastStore";

const profile = (email: string) => ({
  display_name: "",
  timezone: "UTC",
  daily_goal: 20,
  reminder_enabled: false,
  reminder_hour: 18,
  avatar_url: null,
  avatar_alt: `Profile picture of ${email.split("@")[0]}`,
});

export const ALICE: User = {
  id: 1,
  email: "alice@example.com",
  is_staff: false,
  ...profile("alice@example.com"),
};
export const BOB: User = {
  id: 2,
  email: "bob@example.com",
  is_staff: false,
  ...profile("bob@example.com"),
};
export const ADMIN: User = {
  id: 3,
  email: "admin@example.com",
  is_staff: true,
  ...profile("admin@example.com"),
};

/** A deck that isn't shared (the sharing fields of a Deck). */
export const SHARING_OFF = {
  is_public: false,
  share_slug: null,
  sharing_locked: false,
  sharing_note: "",
  attribution: "",
};

export const session = (access: string, user: User = ALICE): Session => ({ access, user });

export const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

/** A profile picture as the API sends it (jsdom's own Blob can't go through Response). */
export const pictureReply = () =>
  new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { "Content-Type": "image/webp" },
  });

export const failure = (status: number, code: string, fields?: Record<string, string[]>) =>
  reply(status, { error: { status, code, fields } });

type Handler = (init: RequestInit) => Response | Promise<Response>;

/**
 * Replaces fetch. Routes are "METHOD /path"; a list of handlers is used up one per call, with the
 * last one repeating. An unexpected request fails the test loudly.
 */
export function fakeApi(routes: Record<string, Handler | Handler[]>) {
  const calls: { route: string; headers: Record<string, string>; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const route = `${init.method} ${url.replace(/^\/api/, "")}`;
    // The notices banner asks on every page. Unless a test cares, there is nothing to show, and
    // the call isn't recorded so tests can count their own requests.
    if (route === "GET /notices/" && !routes[route]) return reply(200, []);
    const previous = calls.filter((c) => c.route === route).length;
    calls.push({
      route,
      headers: init.headers as Record<string, string>,
      // An upload stays a FormData so tests can look inside it.
      body:
        init.body instanceof FormData
          ? init.body
          : init.body
            ? JSON.parse(init.body as string)
            : undefined,
    });
    const entry = routes[route];
    if (!entry) throw new Error(`Unexpected request: ${route}`);
    const handler = Array.isArray(entry) ? entry[Math.min(previous, entry.length - 1)] : entry;
    return handler(init);
  });
  return {
    calls,
    count: (route: string) => calls.filter((c) => c.route === route).length,
  };
}

/** A response the test releases when it wants to, to line up races. */
export function deferred() {
  let release!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => (release = resolve));
  return { handler: () => promise, release };
}

export function resetStores() {
  useAuthStore.setState({ status: "loading", user: null, accessToken: null, signedOut: false });
  useToastStore.getState().clear();
}

export function signedIn(access = "access-1", user: User = ALICE) {
  useAuthStore.setState({ status: "authenticated", user, accessToken: access, signedOut: false });
}

export const signedOutVisitor = () => useAuthStore.setState({ status: "anonymous" });

export const toastMessages = () => useToastStore.getState().toasts.map((t) => t.message);
