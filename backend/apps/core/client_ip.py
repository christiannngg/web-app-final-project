"""Works out the caller's IP address for rate limiting, without trusting spoofable headers.

Production request paths:
  browser -> Railway edge -> Django            Railway overwrites X-Real-IP with the caller's IP.
  browser -> Vercel -> Railway edge -> Django  X-Real-IP is then Vercel's address. Vercel passes the
                                               visitor's IP in X-Vercel-Forwarded-For, which we only
                                               believe if Vercel also sent our shared secret.
"""

from django.conf import settings
from django.utils.crypto import constant_time_compare


def client_ip(request) -> str:
    secret = settings.PROXY_SHARED_SECRET
    if secret and constant_time_compare(request.headers.get("X-Origin-Secret", ""), secret):
        visitor = request.headers.get("X-Vercel-Forwarded-For", "").split(",")[0].strip()
        if visitor:
            return visitor

    if settings.TRUST_X_REAL_IP:
        real_ip = request.headers.get("X-Real-IP", "").strip()
        if real_ip:
            return real_ip

    return request.META.get("REMOTE_ADDR", "")
