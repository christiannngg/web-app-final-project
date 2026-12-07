/**
 * Vercel Routing Middleware: forwards /api/* to the Django API on Railway, so the browser only
 * ever talks to one origin. That keeps the refresh cookie first-party (HttpOnly, SameSite=Strict).
 *
 * It also tells Django who the visitor really is. Railway overwrites the usual forwarding headers
 * with Vercel's address, so the visitor's IP travels in X-Client-IP, which Django only believes
 * when the shared secret comes with it. In dev, vite.config.ts does the proxying instead.
 */
import { ipAddress, next, rewrite } from "@vercel/functions";

const API_ORIGIN = "https://web-app-final-project-production.up.railway.app";

/** The same headers vercel.json adds to every page; responses built here don't get those. */
export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export const config = { matcher: ["/api/(.*)", "/s/:slug"] };

const SHARE_PATH = /^\/s\/([A-Za-z0-9_-]{8,64})\/?$/;

export default function middleware(request: Request): Response | Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const share = SHARE_PATH.exec(pathname);
  if (share) return previewPage(request, share[1]);
  // Any other /s/ address is just the app's own page (never something to send to the API).
  if (!pathname.startsWith("/api/")) return next();

  const headers = new Headers(request.headers);
  headers.delete("host"); // the proxy sets the API's own hostname
  vouchForVisitor(request, headers);

  return rewrite(new URL(pathname + search, API_ORIGIN), { request: { headers } });
}

/** Only this file may set these two headers; anything the visitor sent is dropped first. */
function vouchForVisitor(request: Request, headers: Headers) {
  headers.delete("x-origin-secret");
  headers.delete("x-client-ip");
  const secret = process.env.PROXY_SHARED_SECRET;
  const visitorIp = ipAddress(request); // x-real-ip, which Vercel sets itself
  if (secret && visitorIp) {
    headers.set("x-origin-secret", secret);
    headers.set("x-client-ip", visitorIp);
  }
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Link previews (chat apps, social sites) read the HTML without running scripts, so for a shared
 * deck's address we put its Open Graph title and description into the page here. Anything that
 * goes wrong falls back to the normal page; the app sets the same tags itself once it loads.
 * Only the public fields of a public deck are used, and the visitor's cookies are never sent.
 */
async function previewPage(request: Request, slug: string): Promise<Response> {
  try {
    const headers = new Headers({ accept: "application/json" });
    vouchForVisitor(request, headers);
    const [page, deck] = await Promise.all([
      fetch(new URL("/index.html", request.url)),
      fetch(`${API_ORIGIN}/api/decks/shared/${slug}/`, { headers }),
    ]);
    if (!page.ok || !deck.ok) return next();

    const data = (await deck.json()) as {
      title?: unknown;
      description?: unknown;
      author?: unknown;
      card_count?: unknown;
    };
    if (typeof data.title !== "string") return next();
    const author = typeof data.author === "string" ? data.author : "a learner";
    const count = typeof data.card_count === "number" ? data.card_count : 0;
    const description =
      typeof data.description === "string" && data.description
        ? data.description.slice(0, 160)
        : `${count} ${count === 1 ? "card" : "cards"} shared by ${author}`;

    const tags = [
      ["og:title", data.title],
      ["og:description", description],
      ["og:type", "website"],
      ["og:url", request.url],
    ]
      .map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`)
      .join("");
    const html = (await page.text())
      .replace(/<title>.*?<\/title>/s, `<title>${escapeHtml(data.title)} · Flashcards</title>`)
      .replace("</head>", `${tags}</head>`);

    return new Response(html, {
      headers: {
        ...SECURITY_HEADERS,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return next();
  }
}
