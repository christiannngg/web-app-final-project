/**
 * Vercel Routing Middleware: forwards /api/* to the Django API on Railway, so the browser only
 * ever talks to one origin. That keeps the refresh cookie first-party (HttpOnly, SameSite=Strict).
 *
 * It also tells Django who the visitor really is. Railway overwrites the usual forwarding headers
 * with Vercel's address, so the visitor's IP travels in X-Client-IP, which Django only believes
 * when the shared secret comes with it. In dev, vite.config.ts does the proxying instead.
 */
import { ipAddress, rewrite } from "@vercel/functions";

const API_ORIGIN = "https://web-app-final-project-production.up.railway.app";

export const config = { matcher: "/api/(.*)" };

export default function middleware(request: Request): Response {
  const { pathname, search } = new URL(request.url);

  const headers = new Headers(request.headers);
  headers.delete("host"); // the proxy sets the API's own hostname
  // Only this file may set these; drop anything the visitor sent.
  headers.delete("x-origin-secret");
  headers.delete("x-client-ip");

  const secret = process.env.PROXY_SHARED_SECRET;
  const visitorIp = ipAddress(request); // x-real-ip, which Vercel sets itself
  if (secret && visitorIp) {
    headers.set("x-origin-secret", secret);
    headers.set("x-client-ip", visitorIp);
  }

  return rewrite(new URL(pathname + search, API_ORIGIN), { request: { headers } });
}
