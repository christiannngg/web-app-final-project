import { create } from "zustand";

import { authApi, isApiError, setAuthHooks } from "../api";
import type { Credentials, LoginDetails, Session, User } from "../api";
import { withSessionLock } from "../lib/sessionLock";
import { toast } from "./toastStore";

/**
 * loading      checking whether the refresh cookie still works
 * unavailable  couldn't find out (offline, server error): don't claim the user is logged out
 */
export type AuthStatus = "loading" | "authenticated" | "anonymous" | "unavailable";

export const EXPIRED_MESSAGE = "Your session has expired. Please log in again.";

interface AuthState {
  status: AuthStatus;
  user: User | null;
  /** Kept in memory only: never in localStorage, where injected scripts could read it */
  accessToken: string | null;
  /** True after a deliberate logout, so the next login doesn't jump back to the previous page */
  signedOut: boolean;
  restore: () => Promise<void>;
  login: (details: LoginDetails) => Promise<void>;
  register: (details: LoginDetails) => Promise<void>;
  logout: () => Promise<void>;
}

type TabMessage = "signed-in" | "signed-out";

const channel =
  typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("flashcards-auth");
const tellOtherTabs = (message: TabMessage) => channel?.postMessage(message);

export const useAuthStore = create<AuthState>((set) => {
  const start = async (call: () => Promise<Session>) => {
    await withSessionLock(async () => applySession(await call()));
    tellOtherTabs("signed-in");
  };

  return {
    status: "loading",
    user: null,
    accessToken: null,
    signedOut: false,

    restore: async () => {
      set({ status: "loading" });
      try {
        if (!(await refreshSession())) endSession();
      } catch {
        set({ status: "unavailable", user: null, accessToken: null });
      }
    },

    login: (details) => start(() => authApi.login(details)),
    register: (details) => start(() => authApi.register(details)),

    // Throws if the server couldn't be told: the cookie would still work, so stay logged in.
    logout: async () => {
      await withSessionLock(async () => {
        await authApi.logout();
        endSession({ signedOut: true });
      });
      tellOtherTabs("signed-out");
    },
  };
});

function applySession(session: Session) {
  useAuthStore.setState({
    status: "authenticated",
    user: session.user,
    accessToken: session.access,
    signedOut: false,
  });
}

function endSession({ signedOut = false } = {}) {
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null, signedOut });
}

let refreshing: Promise<boolean> | null = null;

/**
 * Swaps the refresh cookie for a new access token. Resolves false if there is no usable session,
 * and rejects if we couldn't find out. Callers that arrive together share one request.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= withSessionLock(async () => {
    try {
      const session = await authApi.refresh();
      if (!session) return false;
      applySession(session);
      return true;
    } catch (err) {
      if (isApiError(err) && err.status === 401) return false;
      throw err;
    }
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** A request was rejected with 401. True means "try it again". */
async function handleUnauthorized(used: Credentials): Promise<boolean> {
  const { status, user, accessToken } = useAuthStore.getState();
  if (status !== "authenticated" || user?.id !== used.userId) return false;
  if (accessToken !== used.token) return true; // another request already refreshed

  if (await refreshSession()) return useAuthStore.getState().user?.id === used.userId;

  // Several requests can fail together; only the first one ends the session and says so.
  if (useAuthStore.getState().status === "authenticated") {
    endSession();
    toast.info(EXPIRED_MESSAGE);
  }
  return false;
}

setAuthHooks({
  getCredentials: () => {
    const { accessToken, user } = useAuthStore.getState();
    return accessToken && user ? { token: accessToken, userId: user.id } : null;
  },
  onUnauthorized: handleUnauthorized,
});

// Keep every open tab in step: logging out anywhere logs out everywhere.
channel?.addEventListener("message", (event: MessageEvent<TabMessage>) => {
  if (event.data === "signed-out") {
    if (useAuthStore.getState().status !== "authenticated") return;
    endSession({ signedOut: true });
    toast.info("You logged out in another tab.");
  } else if (event.data === "signed-in") {
    refreshSession()
      .then((ok) => {
        if (!ok) endSession();
      })
      .catch(() => undefined); // the next request will sort it out
  }
});
