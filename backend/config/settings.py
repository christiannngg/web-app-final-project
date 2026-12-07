"""Django settings. Everything environment-specific comes from env vars (see .env.example)."""

import os
from datetime import timedelta
from pathlib import Path

import dj_database_url
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
# Repo-root .env is shared with docker-compose; backend/.env is optional override.
load_dotenv(BASE_DIR.parent / ".env")
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [v.strip() for v in os.environ.get(name, default).split(",") if v.strip()]


DEBUG = env_bool("DJANGO_DEBUG", False)

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "insecure-dev-only-key-change-me-never-use-in-prod"
    else:
        raise RuntimeError("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is false.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

# Django's own /admin/ login isn't covered by the API rate limits, so it is off in production
# unless explicitly enabled.
ADMIN_ENABLED = env_bool("DJANGO_ADMIN_ENABLED", DEBUG)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "rest_framework_simplejwt.token_blacklist",
    "apps.core",
    "apps.accounts",
    "apps.decks",
    "apps.study",
    "apps.search",
    "apps.portability",
    "apps.sharing",
    "apps.ai",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "apps.core.middleware.NoStoreApiMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# These two names are lowercase on purpose: Django treats every UPPERCASE name here as a setting
# and prints settings on debug error pages, without hiding the password inside a database URL.
_database_url = os.environ.get("DATABASE_URL", "").strip()
if not _database_url:
    if DEBUG:
        _database_url = "postgres://flashcards:flashcards@localhost:5432/flashcards"
    else:
        # An empty value usually means a Railway reference like ${{Postgres.DATABASE_URL}}
        # points at a service name that doesn't exist. Fail loudly instead of a vague DB error.
        raise RuntimeError(
            "DATABASE_URL is empty. Add a Postgres service and set "
            "DATABASE_URL=${{<postgres service name>.DATABASE_URL}}."
        )

DATABASES = {"default": dj_database_url.parse(_database_url, conn_max_age=60)}

# Rate-limit counters. A database cache is shared by every gunicorn worker (the default
# in-memory cache is per process). The table is created by `migrate`.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "django_cache",
        "OPTIONS": {"MAX_ENTRIES": 10000},
    }
}

AUTH_USER_MODEL = "accounts.User"

# Argon2 first (used for every new hash); the rest only let older hashes be verified and upgraded.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"  # store everything in UTC; display in the user's timezone (Sprint 3+)
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}
if DEBUG:
    STORAGES["staticfiles"] = {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- CORS / CSRF: locked to the frontend origin(s), never "allow all" -------------------------
CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:5173")
CORS_ALLOW_ALL_ORIGINS = False
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS", "http://localhost:5173")

# --- Email (reminders). Prints to the console unless a real backend is configured ------------
# The address the frontend is served from. Links in emails point here.
FRONTEND_URL = os.environ.get("FRONTEND_URL", "").strip().rstrip("/") or (
    CORS_ALLOWED_ORIGINS[0] if CORS_ALLOWED_ORIGINS else "http://localhost:5173"
)
EMAIL_BACKEND = os.environ.get(
    "EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend"
).strip()
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "flashcards@example.com").strip()
EMAIL_HOST = os.environ.get("EMAIL_HOST", "").strip()
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587") or 587)
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "").strip()
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_TIMEOUT = 20

# --- HTTPS / security headers (on whenever DEBUG is off) ------------------------------------
if not DEBUG:
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", True)
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]  # platform health probes arrive over plain HTTP
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")  # host terminates TLS
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"

# --- DRF: secure by default; endpoints opt in to public access explicitly ----------------------
REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    # JSON in, JSON out. Form posts are not accepted anywhere except the two upload endpoints,
    # which ask for multipart themselves.
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "TEST_REQUEST_DEFAULT_FORMAT": "json",  # only affects the test client
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_THROTTLE_RATES": {
        "login": "5/min",  # per address + email
        "login_ip": "20/min",  # per address, across emails
        "register": "10/hour",
        "session": "60/min",  # refresh and logout
        "password": "5/min",  # changing a password, per account
        "review": "120/min",  # study ratings, per account
        "csv_import": "60/hour",  # previews and imports, per account
        "csv_export": "60/hour",
        "unsubscribe": "20/hour",  # reminder unsubscribe links, per address
        "public_deck": "120/min",  # the public deck page, per address
        "share": "30/hour",  # turning sharing on or off, per account
        "clone": "30/hour",
        "report": "10/hour",
        "ai": "6/min",  # AI generations, per account (the daily quota is separate)
    },
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

# --- API description (docs/openapi.yaml, made by `manage.py spectacular`) ---
# There is deliberately no public /api/schema/ or Swagger page: the file in the repo is the docs.
SPECTACULAR_SETTINGS = {
    "TITLE": "AI Flashcards API",
    "DESCRIPTION": (
        "Django REST API behind the AI Flashcards app. Sign in with POST /api/auth/login/ and send "
        "the returned access token as `Authorization: Bearer <token>`. Errors share one shape: "
        '`{"error": {"status", "code", "message", "fields"}}`.'
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": r"/api",
}

# --- AI card generation (Sprint 5) ---------------------------------------------------------------
# The key stays on the server. Without it, generating cards answers "not set up" (503).
AI_API_KEY = os.environ.get("AI_API_KEY", "")
AI_MODEL = os.environ.get("AI_MODEL") or "gpt-4o-mini"
AI_BASE_URL = os.environ.get("AI_BASE_URL") or "https://api.openai.com/v1"
# "fake" makes simple cards from the notes with no network, for demos. It only works with DEBUG on.
AI_PROVIDER = os.environ.get("AI_PROVIDER") or "openai"
AI_DAILY_QUOTA_PER_USER = int(os.environ.get("AI_DAILY_QUOTA_PER_USER", "20") or 20)
AI_MAX_INPUT_CHARS = 8000
AI_MIN_INPUT_CHARS = 20
AI_MAX_CARDS = 20
# Shorter than gunicorn's 30 s worker timeout, so a slow provider gets a clear error, not a kill.
AI_TIMEOUT_SECONDS = 25

# --- Auth tokens ------------------------------------------------------------------------------
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "CHECK_REVOKE_TOKEN": True,  # changing the password invalidates existing tokens
}
REFRESH_COOKIE_NAME = "flashcards_refresh"
REFRESH_COOKIE_PATH = "/api/auth/"  # only sent to the auth endpoints
REFRESH_COOKIE_SECURE = not DEBUG

# --- Client IP for rate limiting (see apps/core/client_ip.py) ---------------------------------
TRUST_X_REAL_IP = not DEBUG  # Railway's edge overwrites this header
PROXY_SHARED_SECRET = os.environ.get("PROXY_SHARED_SECRET", "").strip()
