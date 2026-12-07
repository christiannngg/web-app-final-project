#!/usr/bin/env python3
"""Check a live deployment from the outside, without logging in or changing anything.

    python scripts/smoke.py https://your-app.vercel.app
    python scripts/smoke.py https://your-app.vercel.app --share-slug AbC123xyz   # a public deck
    python scripts/smoke.py https://your-app.vercel.app --login demo@example.com  # asks for the password

It looks at what the final checklist asks about the live URL: HTTPS only, security headers,
the API's health and cold-start time, CORS, error pages and (with --login) the cookie flags.
Exit code 0 means every check passed. Standard library only.
"""

import argparse
import getpass
import http.client
import json
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

COLD_START_LIMIT = 10.0  # seconds for the first request to the API after it has been idle
WARM_LIMIT = 2.0


class Result:
    def __init__(self):
        self.rows: list[tuple[bool, str, str]] = []

    def check(self, ok: bool, name: str, detail: str = "") -> bool:
        self.rows.append((bool(ok), name, detail))
        return bool(ok)

    @property
    def failed(self):
        return [row for row in self.rows if not row[0]]


def fetch(url, method="GET", headers=None, data=None, follow=False, timeout=30):
    """Returns (status, headers, body_text, seconds). Never follows redirects unless asked."""

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(*([] if follow else [NoRedirect()]))
    request = urllib.request.Request(url, method=method, headers=headers or {}, data=data)
    started = time.monotonic()
    try:
        with opener.open(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
            return response.status, response.headers, body, time.monotonic() - started
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        return err.code, err.headers, body, time.monotonic() - started


def check_https_only(base, out: Result):
    parts = urllib.parse.urlsplit(base)
    out.check(parts.scheme == "https", "the public address is https", base)
    if parts.scheme != "https":
        return
    plain = f"http://{parts.netloc}/"
    try:
        status, headers, _, _ = fetch(plain)
        target = headers.get("Location", "")
        out.check(
            status in (301, 302, 307, 308) and target.startswith("https://"),
            "plain http redirects to https",
            f"{status} -> {target or 'no Location'}",
        )
    except (urllib.error.URLError, OSError, http.client.HTTPException) as err:
        # Some hosts refuse port 80 altogether, which is also safe.
        out.check(True, "plain http is refused or redirected", str(err))


def check_headers(base, out: Result):
    status, headers, body, _ = fetch(base + "/", follow=True)
    out.check(status == 200, "the home page loads", str(status))
    csp = headers.get("Content-Security-Policy", "")
    out.check(bool(csp), "Content-Security-Policy is set")
    out.check(
        csp and not any(bad in csp for bad in ("unsafe-inline", "unsafe-eval", " * ")),
        "the policy has no unsafe-inline, unsafe-eval or wildcard",
    )
    out.check(
        headers.get("X-Content-Type-Options", "").lower() == "nosniff", "X-Content-Type-Options: nosniff"
    )
    hsts = headers.get("Strict-Transport-Security", "")
    max_age = next((int(p.split("=")[1]) for p in hsts.replace(" ", "").split(";") if p.startswith("max-age=")), 0)
    out.check(max_age >= 31536000, "HSTS lasts at least a year", hsts or "missing")
    out.check(headers.get("X-Frame-Options", "").upper() == "DENY" or "frame-ancestors 'none'" in csp, "clickjacking is blocked")
    out.check("Referrer-Policy" in headers, "Referrer-Policy is set")
    out.check("<div id=\"root\">" in body, "the app shell is served")


def check_api(base, out: Result):
    api = base + "/api"
    status, _, body, first = fetch(api + "/health/")
    ok = status == 200
    try:
        ok = ok and json.loads(body).get("status") == "ok"
    except ValueError:
        ok = False
    out.check(ok, "the API health check is ok and reaches the database", f"{status} {body[:80]}")
    out.check(first <= COLD_START_LIMIT, "first request (cold start) is fast enough", f"{first:.1f}s")
    _, _, _, second = fetch(api + "/health/")
    out.check(second <= WARM_LIMIT, "a warm request is fast", f"{second:.2f}s")

    status, _, body, _ = fetch(api + "/decks/")
    out.check(status == 401, "a private route refuses visitors", str(status))
    out.check("Traceback" not in body and "<html" not in body.lower(), "errors are JSON, never a stack trace")

    status, _, body, _ = fetch(api + "/nothing-here/")
    out.check(status == 404 and "Traceback" not in body, "unknown routes are a clean 404", str(status))

    status, headers, _, _ = fetch(
        api + "/auth/login/",
        method="OPTIONS",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    out.check(
        headers.get("Access-Control-Allow-Origin") not in ("*", "https://evil.example"),
        "another website cannot call the API from a browser (CORS)",
        headers.get("Access-Control-Allow-Origin", "no header"),
    )

    status, _, body, _ = fetch(api + "/decks/shared/definitely-not-a-real-link/")
    out.check(status == 404, "an unknown public link is a 404", str(status))


def check_public_deck(base, slug, out: Result):
    status, headers, body, _ = fetch(f"{base}/api/decks/shared/{slug}/")
    out.check(status == 200, "the public deck loads without logging in", str(status))
    if status == 200:
        out.check("@" not in json.loads(body).get("author", ""), "the author is not an email address")
        out.check("no-store" in headers.get("Cache-Control", ""), "the public deck is not cached")
    status, headers, body, _ = fetch(f"{base}/s/{slug}", follow=True)
    out.check('property="og:title"' in body, "the share link has an Open Graph title", str(status))


def check_login(base, email, password, out: Result):
    payload = json.dumps({"email": email, "password": password}).encode()
    status, headers, body, _ = fetch(
        base + "/api/auth/login/",
        method="POST",
        data=payload,
        headers={"Content-Type": "application/json", "X-Requested-With": "flashcards-web", "Origin": base},
    )
    if not out.check(status == 200, "the demo account can log in", str(status)):
        return
    cookies = headers.get_all("Set-Cookie") or []
    refresh = next((c for c in cookies if c.lower().startswith("flashcards_refresh=")), "")
    flags = refresh.lower()
    out.check("httponly" in flags, "the refresh cookie is HttpOnly")
    out.check("secure" in flags, "the refresh cookie is Secure")
    out.check("samesite=strict" in flags, "the refresh cookie is SameSite=Strict")
    out.check("path=/api/auth/" in flags, "the refresh cookie is only sent to /api/auth/")
    out.check("refresh" not in json.loads(body), "the refresh token is not in the response body")
    access = json.loads(body).get("access", "")
    status, _, me, _ = fetch(base + "/api/me/", headers={"Authorization": f"Bearer {access}"})
    out.check(status == 200 and password not in me, "the signed-in user can load their profile", str(status))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("url", help="the frontend address, e.g. https://your-app.vercel.app")
    parser.add_argument("--share-slug", help="the slug of a public deck, to check the public page")
    parser.add_argument("--login", metavar="EMAIL", help="also log in as this account (asks for the password)")
    args = parser.parse_args(argv)

    base = args.url.rstrip("/")
    out = Result()
    ssl.create_default_context()  # fail early if the local TLS setup is broken
    check_https_only(base, out)
    check_headers(base, out)
    check_api(base, out)
    if args.share_slug:
        check_public_deck(base, args.share_slug, out)
    if args.login:
        check_login(base, args.login, getpass.getpass(f"Password for {args.login}: "), out)

    for ok, name, detail in out.rows:
        print(f"{'ok  ' if ok else 'FAIL'} {name}" + (f"  ({detail})" if detail and not ok else ""))
    print(f"\n{len(out.rows) - len(out.failed)} of {len(out.rows)} checks passed.")
    return 1 if out.failed else 0


if __name__ == "__main__":
    sys.exit(main())
