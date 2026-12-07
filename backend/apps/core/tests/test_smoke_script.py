"""scripts/smoke.py checks the live site. Here it is pointed at a pretend site, good and bad."""

import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "smoke.py"
pytestmark = pytest.mark.skipif(not SCRIPT.exists(), reason="scripts/ is not in this checkout")

GOOD_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
}


def load():
    spec = importlib.util.spec_from_file_location("smoke", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def serve(headers, health_ok=True, cors="*"):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send(self, status, body, extra=None, content_type="application/json"):
            data = body.encode()
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            for key, value in {**headers, **(extra or {})}.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self.send(204, "", {"Access-Control-Allow-Origin": cors} if cors else {})

        def do_GET(self):
            if self.path == "/":
                self.send(200, '<html><div id="root"></div></html>', content_type="text/html")
            elif self.path == "/api/health/":
                ok = health_ok
                self.send(200 if ok else 503, json.dumps({"status": "ok" if ok else "error"}))
            elif self.path == "/api/decks/":
                self.send(401, json.dumps({"error": {"code": "not_authenticated"}}))
            elif self.path.startswith("/api/decks/shared/real"):
                self.send(200, json.dumps({"author": "Ana"}), {"Cache-Control": "no-store"})
            elif self.path == "/s/real":
                self.send(200, '<meta property="og:title" content="x">', content_type="text/html")
            else:
                self.send(404, json.dumps({"error": {"code": "not_found"}}))

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_port}"


def run(smoke, base, *checks):
    out = smoke.Result()
    for check in checks:
        check(base, out)
    return out


def test_a_well_configured_site_passes():
    smoke = load()
    server, base = serve(GOOD_HEADERS, cors="https://app.example.com")
    try:
        out = run(smoke, base, smoke.check_headers, smoke.check_api)
        out2 = smoke.Result()
        smoke.check_public_deck(base, "real", out2)
    finally:
        server.shutdown()
    assert out.failed == [], out.failed
    assert out2.failed == [], out2.failed


def test_missing_headers_a_wildcard_policy_and_a_down_database_are_all_reported():
    smoke = load()
    bad = {"Content-Security-Policy": "script-src 'unsafe-inline' *"}
    server, base = serve(bad, health_ok=False, cors="*")
    try:
        out = run(smoke, base, smoke.check_headers, smoke.check_api)
    finally:
        server.shutdown()
    failed = " | ".join(name for _, name, _ in out.failed)
    for expected in (
        "no unsafe-inline",
        "nosniff",
        "HSTS",
        "clickjacking",
        "health check",
        "CORS",
    ):
        assert expected in failed, f"{expected!r} not reported in: {failed}"


def test_plain_http_addresses_fail_the_https_check():
    smoke = load()
    out = smoke.Result()
    smoke.check_https_only("http://example.com", out)
    assert [name for ok, name, _ in out.rows if not ok] == ["the public address is https"]


def test_the_exit_code_is_nonzero_when_anything_fails(monkeypatch, capsys):
    smoke = load()
    server, base = serve({}, health_ok=False)
    try:
        monkeypatch.setattr(smoke, "check_https_only", lambda *_: None)
        assert smoke.main([base]) == 1
    finally:
        server.shutdown()
    assert "FAIL" in capsys.readouterr().out
