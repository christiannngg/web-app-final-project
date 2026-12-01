import { api } from "./client";

export interface User {
  id: number;
  email: string;
  is_staff: boolean;
}

/** What register, login and refresh return. The refresh token travels only in the cookie. */
export interface Session {
  access: string;
  user: User;
}

export interface LoginDetails {
  email: string;
  password: string;
}

// Session calls share one lock (see stores/authStore.ts), so none may hang forever.
const sessionCall = () => ({ auth: false, signal: AbortSignal.timeout(15_000) });

export const authApi = {
  register: (details: LoginDetails) => api.post<Session>("/auth/register/", details, sessionCall()),
  login: (details: LoginDetails) => api.post<Session>("/auth/login/", details, sessionCall()),
  /** Resolves undefined (204) when nobody is signed in. */
  refresh: () => api.post<Session | undefined>("/auth/refresh/", undefined, sessionCall()),
  logout: () => api.post<void>("/auth/logout/", undefined, sessionCall()),
  me: (signal?: AbortSignal) => api.get<User>("/me/", { signal }),
};
