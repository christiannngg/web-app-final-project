from rest_framework.throttling import SimpleRateThrottle


class ReviewThrottle(SimpleRateThrottle):
    """Ratings are one tap each; this is far above real use and stops a script flooding the log."""

    scope = "review"

    def get_cache_key(self, request, view):
        if not request.user.is_authenticated:
            return None
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk}
