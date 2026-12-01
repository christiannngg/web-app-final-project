class NoStoreApiMiddleware:
    """API responses can contain private data and tokens: no browser or CDN may cache them.

    A view that is safe to cache can set its own Cache-Control header.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/") and not response.has_header("Cache-Control"):
            response["Cache-Control"] = "no-store"
        return response
