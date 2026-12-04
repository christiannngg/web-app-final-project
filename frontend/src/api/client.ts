import { ApiError, type FieldErrors } from "./errors";

// Always same-origin: the Vite proxy (dev) or middleware.ts (production) forwards it to Django.
// The refresh cookie is SameSite=Strict, so calling the API's own domain directly would not work.
const BASE_URL = "/api";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  method?: Method;
  /** A FormData body is sent as a multipart upload; anything else is sent as JSON */
  body?: unknown;
  /** "blob" for files such as the profile picture */
  responseType?: "json" | "blob";
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Set false for the sign-in endpoints, which must not send (or retry with) an access token */
  auth?: boolean;
}

/** An access token and whose it is, so a retried request can never switch accounts. */
export interface Credentials {
  token: string;
  userId: number;
}

export interface AuthHooks {
  getCredentials: () => Credentials | null;
  /** Called when a request gets a 401. Resolve true to send it again with fresh credentials. */
  onUnauthorized: (used: Credentials) => Promise<boolean>;
}

// The auth store plugs in here; nothing else in the app should build auth headers.
let auth: AuthHooks = { getCredentials: () => null, onUnauthorized: async () => false };
export function setAuthHooks(hooks: AuthHooks) {
  auth = hooks;
}

interface ErrorBody {
  error?: { code?: string; message?: string; fields?: FieldErrors };
}

/** undefined for an empty body; null for a body that isn't JSON. */
async function parseJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The single place the app talks to the API. Throws ApiError with a user-friendly message. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return send<T>(path, options, true);
}

async function send<T>(path: string, options: RequestOptions, mayRetry: boolean): Promise<T> {
  const { method = "GET", body, signal, headers = {}, responseType = "json" } = options;
  const isUpload = body instanceof FormData;
  const credentials = options.auth === false ? null : auth.getCredentials();

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path.startsWith("/") ? path : `/${path}`}`, {
      method,
      signal,
      credentials: "same-origin",
      headers: {
        Accept: responseType === "blob" ? "*/*" : "application/json",
        // Required by the API on cookie endpoints: a cross-site form can't add custom headers.
        "X-Requested-With": "flashcards-web",
        // For an upload the browser must write Content-Type itself, to include the boundary.
        ...(body !== undefined && !isUpload ? { "Content-Type": "application/json" } : {}),
        ...(credentials ? { Authorization: `Bearer ${credentials.token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isUpload ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err; // caller cancelled
    throw new ApiError(0);
  }

  if (res.status === 401 && credentials && mayRetry) {
    if (await auth.onUnauthorized(credentials)) return send<T>(path, options, false);
  }

  if (res.ok && responseType === "blob") return (await res.blob()) as T;

  const data = await parseJson(res);
  if (!res.ok) {
    const e = (data as ErrorBody | null | undefined)?.error;
    // Use our friendly message for the status; keep server field errors for inline form display.
    throw new ApiError(res.status, e?.code, e?.fields);
  }
  // A "successful" page of HTML means the /api proxy is misconfigured, not that it worked.
  if (data === null) throw new ApiError(502, "bad_response");
  return data as T;
}

type Options = Omit<RequestOptions, "method" | "body">;

export const api = {
  get: <T>(path: string, opts?: Options) => request<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts?: Options) =>
    request<T>(path, { ...opts, method: "POST", body }),
  put: <T>(path: string, body?: unknown, opts?: Options) =>
    request<T>(path, { ...opts, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, opts?: Options) =>
    request<T>(path, { ...opts, method: "PATCH", body }),
  delete: <T>(path: string, opts?: Options) => request<T>(path, { ...opts, method: "DELETE" }),
};
