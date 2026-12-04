import { create } from "zustand";

import { authApi, isApiError, profileApi, setAuthHooks } from "../api";
import type {
  Credentials,
  LoginDetails,
  PasswordChange,
  RegisterDetails,
  Session,
  User,
} from "../api";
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
  register: (details: RegisterDetails) => Promise<void>;
  logout: () => Promise<void>;
  /** Show what the server now says about the signed-in user (after saving settings) */
  setUser: (user: User) => void;
  /** Throws if the password wasn't changed. On success this device gets a fresh session. */
  changePassword: (change: PasswordChange) => Promise<void>;
}

type TabMessage = "signed-in" | "signed-out";

const channel =
  typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("flashcards-auth");
const tellOtherTabs = (message: TabMessage) => channel?.postMessage(message);

export const useAuthStore = create<AuthState>((set, get) => {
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
        const result = await refreshSession();
        if (result === "active") return;
        // Say why someone who was logged in last time is now being asked to log in again.
        // The status check stops simultaneous callers from repeating the message.
        if (result === "expired" && get().status === "loading") toast.info(EXPIRED_MESSAGE);
        endSession();
      } catch {
        set({ status: "unavailable", user: null, accessToken: null });
      }
    },

    login: (details) => start(() => authApi.login(details)),
    register: (details) => start(() => authApi.register(details)),

    setUser: (user) => {
      // Never let a late response swap in someone else's details after an account switch.
      if (get().user?.id === user.id) set({ user });
    },

    changePassword: async (change) => {
      // Not inside the session lock: if the access token has just expired, this request's retry
      // needs that lock to refresh it.
      const session = await profileApi.changePassword(change);
      await withSessionLock(async () => applySession(session));
      tellOtherTabs("signed-in");
    },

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

/**
 * active   there is a new access token
 * none     nobody is signed in (no cookie)
 * expired  there was a session, but the API no longer accepts it
 */
export type RefreshResult = "active" | "none" | "expired";

let refreshing: Promise<RefreshResult> | null = null;

/**
 * Swaps the refresh cookie for a new access token. Rejects if we couldn't find out whether the
 * session is still good. Callers that arrive together share one request.
 */
export function refreshSession(): Promise<RefreshResult> {
  refreshing ??= withSessionLock(async (): Promise<RefreshResult> => {
    try {
      const session = await authApi.refresh();
      if (!session) return "none";
      applySession(session);
      return "active";
    } catch (err) {
      if (isApiError(err) && err.status === 401) return "expired";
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

  if ((await refreshSession()) === "active") {
    return useAuthStore.getState().user?.id === used.userId;
  }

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
      .then((result) => {
        if (result !== "active") endSession();
      })
      .catch(() => undefined); // the next request will sort it out
  }
});
