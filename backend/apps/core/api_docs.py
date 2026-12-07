"""The description of every endpoint, kept in one place so the views stay easy to read.

`manage.py spectacular --file ../docs/openapi.yaml` turns this and the serializers into the
OpenAPI file in docs/. A test fails if the file in the repo is out of date or any endpoint is
missing from it.
"""

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiParameter,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from rest_framework import serializers as s

Int, Str, Bool = s.IntegerField, s.CharField, s.BooleanField
DT = s.DateTimeField


def shape(name, many=False, **fields):
    return inline_serializer(name=name, fields=fields, many=many)


Error = shape(
    "Error",
    error=shape(
        "ErrorBody",
        status=Int(),
        code=Str(help_text="Stable, machine-readable, e.g. `validation_error`."),
        message=Str(help_text="A plain sentence that is safe to show to a person."),
        fields=s.DictField(child=s.ListField(child=Str()), required=False),
    ),
)
ERRORS = {
    400: Error,
    401: Error,
    403: Error,
    404: Error,
    429: Error,
}


def errors(*codes):
    return {code: ERRORS[code] for code in codes}


PublicCard = shape("PublicCard", front=Str(), back=Str(), hint=Str())
Session = shape(
    "Session",
    access=Str(help_text="Short-lived access token. The refresh token travels only in a cookie."),
    user=shape("SessionUser", id=Int(), email=s.EmailField(), is_staff=Bool()),
)
ReportRow = shape(
    "ReportRow",
    id=Int(),
    reason=Str(),
    reason_label=Str(),
    details=Str(),
    status=s.ChoiceField(["open", "dismissed", "actioned"]),
    created_at=DT(),
    reporter=Str(),
    resolved_at=DT(allow_null=True),
    resolved_by=Str(allow_null=True),
    resolution_note=Str(),
    deck=shape(
        "ReportDeck",
        id=Int(),
        title=Str(),
        owner=Str(),
        is_public=Bool(),
        sharing_locked=Bool(),
        card_count=Int(allow_null=True),
    ),
)
Notice = shape(
    "Notice",
    many=True,
    id=Int(),
    kind=Str(),
    message=Str(),
    deck=Int(allow_null=True),
    created_at=DT(),
)
Note = shape("Note", note=Str(required=False, help_text="Shown to the deck's owner."))
RequiredNote = shape("RequiredNote", note=Str(help_text="Why. The owner sees this."))
ImportReport = shape(
    "ImportReport",
    ok=Bool(help_text="False when the file has problems; nothing is saved then."),
    committed=Bool(),
    totals=s.DictField(),
    decks=s.ListField(child=s.DictField()),
    warnings=s.ListField(child=Str()),
    errors=s.ListField(child=s.DictField(), help_text="Row and column of each problem."),
)
StudyCard = shape(
    "StudyCard",
    id=Int(),
    deck=Int(),
    deck_title=Str(),
    front=Str(),
    back=Str(),
    hint=Str(),
    is_new=Bool(),
    due_at=DT(allow_null=True),
)
Day = shape("StatsDay", date=s.DateField(), reviews=Int(), correct=Int())

STUDY = ["Study"]


def docs():
    """Attach a description to each view. Called once, when Django starts."""
    from apps.accounts import views as accounts
    from apps.ai import views as ai
    from apps.core import views as core
    from apps.decks import views as decks
    from apps.portability import views as portability
    from apps.search import views as search
    from apps.sharing import views as sharing
    from apps.study import views as study

    def tag(view, tags, **methods):
        extend_schema_view(**methods)(view)
        extend_schema(tags=tags)(view)

    tag(
        accounts.RegisterView,
        ["Account"],
        post=extend_schema(
            summary="Create an account and sign in",
            request=shape(
                "Register", email=s.EmailField(), password=Str(), timezone=Str(required=False)
            ),
            responses={201: Session, **errors(400, 429)},
            auth=[],
        ),
    )
    tag(
        accounts.LoginView,
        ["Account"],
        post=extend_schema(
            summary="Sign in",
            description="Returns an access token and sets the refresh cookie (HttpOnly, SameSite=Strict).",
            request=shape("Login", email=s.EmailField(), password=Str()),
            responses={200: Session, **errors(400, 401, 429)},
            auth=[],
        ),
    )
    tag(
        accounts.RefreshView,
        ["Account"],
        post=extend_schema(
            summary="Swap the refresh cookie for a new access token",
            description="204 when nobody is signed in. Refresh tokens are single-use.",
            request=None,
            responses={200: Session, 204: None, **errors(401, 429)},
            auth=[],
        ),
    )
    tag(
        accounts.LogoutView,
        ["Account"],
        post=extend_schema(
            summary="Sign out and revoke the refresh token",
            request=None,
            responses={204: None, 429: Error},
            auth=[],
        ),
    )
    tag(
        accounts.MeView,
        ["Account"],
        get=extend_schema(
            summary="The signed-in user", responses={200: shape("Me", id=Int(), email=Str())}
        ),
        patch=extend_schema(
            summary="Change display name, timezone, daily goal or reminder settings",
            description="Email and role cannot be changed here.",
            request=shape(
                "ProfileChanges",
                display_name=Str(required=False),
                timezone=Str(required=False),
                daily_goal=Int(required=False),
                reminder_enabled=Bool(required=False),
                reminder_hour=Int(required=False),
            ),
            responses={200: shape("MeUpdated", id=Int()), **errors(400)},
        ),
    )
    tag(
        accounts.AvatarView,
        ["Account"],
        get=extend_schema(
            summary="Your profile picture",
            responses={(200, "image/webp"): OpenApiTypes.BINARY, 404: Error},
        ),
        put=extend_schema(
            summary="Upload a profile picture (JPEG, PNG or WebP, up to 2 MB)",
            request={"multipart/form-data": shape("AvatarUpload", file=s.ImageField())},
            responses={200: shape("AvatarSaved", avatar_url=Str()), **errors(400)},
        ),
        delete=extend_schema(summary="Remove your profile picture", responses={204: None}),
    )
    tag(
        accounts.ChangePasswordView,
        ["Account"],
        post=extend_schema(
            summary="Change your password",
            description="Signs every other device out and returns a fresh session for this one.",
            request=shape("PasswordChange", current_password=Str(), new_password=Str()),
            responses={200: Session, **errors(400, 429)},
        ),
    )
    tag(
        accounts.ModerationSummaryView,
        ["Moderation"],
        get=extend_schema(
            summary="Account totals (admins only)",
            responses={200: shape("ModerationSummary", users=Int(), admins=Int()), 403: Error},
        ),
    )
    tag(
        ai.GenerateCardsView,
        ["AI"],
        post=extend_schema(
            summary="Suggest cards from pasted notes",
            description="Nothing is saved. Counts against a per-minute limit and a daily quota.",
            request=shape("GenerateCards", notes=Str(), count=Int()),
            responses={
                200: shape(
                    "Suggestions",
                    cards=s.ListField(
                        child=shape("Suggestion", front=Str(), back=Str(), hint=Str())
                    ),
                    remaining_today=Int(),
                    daily_quota=Int(),
                ),
                **errors(400, 429),
                502: Error,
                503: Error,
                504: Error,
            },
        ),
    )
    tag(
        ai.AiStatusView,
        ["AI"],
        get=extend_schema(
            summary="Is the AI set up, and what are the limits?",
            responses=shape(
                "AiStatus",
                available=Bool(),
                daily_quota=Int(),
                remaining_today=Int(),
                max_input_chars=Int(),
                min_input_chars=Int(),
                max_cards=Int(),
            ),
        ),
    )
    extend_schema(
        tags=["System"],
        summary="Health check",
        auth=[],
        responses={200: shape("Health", status=Str())},
    )(core.health)

    tag(
        decks.CardListView,
        ["Cards"],
        get=extend_schema(
            summary="Cards in a deck, in order",
            responses={200: decks.CardSerializer(many=True), 404: Error},
        ),
        post=extend_schema(
            summary="Add a card",
            request=decks.CardSerializer,
            responses={201: decks.CardSerializer, **errors(400, 404)},
        ),
    )
    tag(
        decks.CardBulkView,
        ["Cards"],
        post=extend_schema(
            summary="Add many cards at once",
            request=decks.BulkCardsSerializer,
            responses={201: decks.CardSerializer(many=True), **errors(400, 404)},
        ),
    )
    tag(
        decks.CardOrderView,
        ["Cards"],
        put=extend_schema(
            summary="Set the order of every card in the deck",
            request=decks.CardOrderSerializer,
            responses={204: None, **errors(400, 404)},
        ),
    )
    tag(
        decks.CardDetailView,
        ["Cards"],
        patch=extend_schema(
            summary="Edit a card",
            request=decks.CardSerializer,
            responses={200: decks.CardSerializer, **errors(400, 404)},
        ),
        delete=extend_schema(summary="Delete a card", responses={204: None, 404: Error}),
    )
    tag(
        portability.ExportView,
        ["CSV"],
        get=extend_schema(
            summary="Download decks as CSV",
            parameters=[OpenApiParameter("deck", int, description="One deck; omit for all.")],
            responses={(200, "text/csv"): OpenApiTypes.BINARY, 404: Error},
        ),
    )
    tag(
        portability.ImportPreviewView,
        ["CSV"],
        post=extend_schema(
            summary="Check a CSV and show what would be imported",
            request={"multipart/form-data": shape("CsvUpload", file=s.FileField())},
            responses={200: ImportReport, 400: Error, 413: Error},
        ),
    )
    tag(
        portability.ImportCommitView,
        ["CSV"],
        post=extend_schema(
            summary="Import a CSV (one transaction)",
            request={"multipart/form-data": shape("CsvUploadCommit", file=s.FileField())},
            responses={200: ImportReport, 400: Error, 413: Error},
        ),
    )
    for view, what in ((search.DeckSearchView, "decks"), (search.CardSearchView, "cards")):
        tag(
            view,
            ["Search"],
            get=extend_schema(
                summary=f"Search and filter {what}",
                parameters=[
                    OpenApiParameter("q", str),
                    OpenApiParameter("tag", str),
                    OpenApiParameter("folder", str, description="A folder id, or `none`."),
                    OpenApiParameter("due", str, enum=["due", "new", "later"]),
                    OpenApiParameter("page", int),
                    OpenApiParameter("page_size", int),
                    *([OpenApiParameter("deck", int)] if what == "cards" else []),
                ],
                responses={
                    200: shape(
                        f"{what.title()}Page",
                        count=Int(),
                        page=Int(),
                        page_size=Int(),
                        results=s.ListField(child=s.DictField()),
                    ),
                    400: Error,
                },
            ),
        )

    tag(
        sharing.DeckShareView,
        ["Sharing"],
        post=extend_schema(
            summary="Make a deck public and get its link",
            request=None,
            responses={200: decks.DeckSerializer, **errors(403, 404, 429)},
        ),
        delete=extend_schema(
            summary="Stop sharing (the old link never works again)",
            responses={200: decks.DeckSerializer, 404: Error},
        ),
    )
    tag(
        sharing.PublicDeckView,
        ["Sharing"],
        get=extend_schema(
            summary="A public deck, read-only, no login needed",
            description="Only an allowlist of fields. Unknown, private, revoked and locked decks are all 404.",
            auth=[],
            responses={
                200: shape(
                    "PublicDeck",
                    title=Str(),
                    description=Str(),
                    tags=s.ListField(child=Str()),
                    author=Str(help_text='A display name, or "A learner". Never an email.'),
                    card_count=Int(),
                    cards=s.ListField(child=PublicCard),
                    updated_at=DT(),
                    viewer=shape(
                        "Viewer", signed_in=Bool(), is_owner=Bool(), clone_id=Int(allow_null=True)
                    ),
                ),
                404: Error,
                429: Error,
            },
        ),
    )
    tag(
        sharing.CloneView,
        ["Sharing"],
        post=extend_schema(
            summary="Copy a public deck into your library",
            description="Cards only, never review history. A second clone returns your existing copy with `already_cloned: true`.",
            request=None,
            responses={
                201: shape("Cloned", deck=decks.DeckSerializer, already_cloned=Bool()),
                200: shape("AlreadyCloned", deck=decks.DeckSerializer, already_cloned=Bool()),
                **errors(400, 401, 404, 429),
            },
        ),
    )
    tag(
        sharing.ReportView,
        ["Sharing"],
        post=extend_schema(
            summary="Report a public deck",
            request=shape(
                "NewReport",
                reason=s.ChoiceField(["spam", "inappropriate", "copyright", "wrong", "other"]),
                details=Str(required=False),
            ),
            responses={201: shape("Reported", id=Int()), **errors(400, 404, 429)},
        ),
    )
    tag(
        sharing.NoticeListView,
        ["Notices"],
        get=extend_schema(summary="Your unread notices", responses={200: Notice}),
    )
    tag(
        sharing.NoticeDismissView,
        ["Notices"],
        post=extend_schema(
            summary="Dismiss a notice", request=None, responses={204: None, 404: Error}
        ),
    )
    tag(
        sharing.ReportQueueView,
        ["Moderation"],
        get=extend_schema(
            summary="The report queue (admins only)",
            parameters=[OpenApiParameter("status", str, enum=["open", "resolved", "all"])],
            responses={
                200: shape("ReportList", total=Int(), reports=s.ListField(child=ReportRow)),
                403: Error,
            },
        ),
    )
    tag(
        sharing.ReportDetailView,
        ["Moderation"],
        get=extend_schema(
            operation_id="moderation_report_detail",
            summary="One report with the deck's cards (admins only)",
            responses={200: ReportRow, 403: Error, 404: Error},
        ),
    )
    tag(
        sharing.DismissView,
        ["Moderation"],
        post=extend_schema(
            summary="Dismiss a report (admins only)",
            request=Note,
            responses={200: ReportRow, 403: Error, 409: Error},
        ),
    )
    tag(
        sharing.UnpublishView,
        ["Moderation"],
        post=extend_schema(
            summary="Unpublish the deck and lock sharing (admins only)",
            description="The note is required and shown to the owner, who is also emailed.",
            request=RequiredNote,
            responses={200: ReportRow, 400: Error, 403: Error, 409: Error},
        ),
    )
    tag(
        sharing.RestoreView,
        ["Moderation"],
        post=extend_schema(
            summary="Let the owner share the deck again (admins only)",
            request=None,
            responses={200: ReportRow, 403: Error},
        ),
    )

    tag(
        study.DueView,
        STUDY,
        get=extend_schema(
            summary="Today's queue: due cards, then new ones",
            parameters=[OpenApiParameter("deck", int), OpenApiParameter("limit", int)],
            responses={
                200: shape(
                    "Queue",
                    cards=s.ListField(child=StudyCard),
                    counts=s.DictField(child=Int()),
                    next_due_at=DT(allow_null=True),
                    timezone=Str(),
                ),
                400: Error,
            },
        ),
    )
    tag(
        study.SummaryView,
        STUDY,
        get=extend_schema(
            summary="Counts due and new, per deck",
            responses={
                200: shape(
                    "StudySummary", due=Int(), new=Int(), decks=s.ListField(child=s.DictField())
                )
            },
        ),
    )
    tag(
        study.StatsView,
        STUDY,
        get=extend_schema(
            summary="Streaks, accuracy and the reviews-per-day chart",
            parameters=[OpenApiParameter("days", int, description="7 to 365; default 30.")],
            responses={
                200: shape(
                    "Stats",
                    timezone=Str(),
                    today=s.DateField(),
                    days=s.ListField(child=Day),
                    window=s.DictField(),
                    all_time=s.DictField(),
                    streak=s.DictField(),
                    maturity=s.DictField(child=Int()),
                    goal=s.DictField(),
                    has_reviews=Bool(),
                ),
                400: Error,
            },
        ),
    )
    tag(
        study.ReviewView,
        STUDY,
        post=extend_schema(
            summary="Record one answer and schedule the card (SM-2)",
            request=study.ReviewSerializer,
            description="Send a fresh `client_id` per answer; repeating it never schedules twice.",
            responses={
                200: shape(
                    "ReviewResult",
                    card=Int(),
                    quality=Int(),
                    ease=s.FloatField(),
                    interval_days=Int(),
                    repetitions=Int(),
                    due_at=DT(),
                    replayed=Bool(),
                ),
                **errors(400, 404, 429),
            },
        ),
    )
    tag(
        study.UnsubscribeView,
        ["Account"],
        post=extend_schema(
            summary="Turn reminders off from the link in an email",
            description="The signed token is the credential; no login. POST only, so mail scanners cannot unsubscribe anyone.",
            request=shape("Unsubscribe", token=Str()),
            responses={200: shape("Unsubscribed", unsubscribed=Bool()), 400: Error, 429: Error},
            auth=[],
        ),
    )
