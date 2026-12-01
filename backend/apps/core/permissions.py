"""Who may do what.

Every endpoint requires a login unless it opts out (see REST_FRAMEWORK in settings). A learner is
any signed-in user; an admin also has `is_staff`. No API accepts that field: it is granted with
`manage.py set_admin` or directly in the database.
"""

from rest_framework.permissions import BasePermission


class IsAdmin(BasePermission):
    """Signed-in, active staff. Others get 401 if not logged in, otherwise 403."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)


class IsOwner(BasePermission):
    """The object belongs to the signed-in user.

    A view says how to get from the object to its owner with `owner_field`: the default is "owner",
    a profile would use "user", and a card would use "deck.owner". Anything without that path is
    refused. To let admins in as well, write `IsAdmin | IsOwner`.

    On its own this answers 403, which confirms that the object exists. Views should also filter
    their queryset to `request.user`, so that other people's objects are a 404.
    """

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        target = obj
        for name in getattr(view, "owner_field", "owner").split("."):
            target = getattr(target, name, None)
        return target is not None and target == request.user
