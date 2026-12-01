# AI Flashcards with Spaced Repetition

Django + DRF API, PostgreSQL, React + TypeScript (Vite), Zustand. Monorepo: `/backend` and `/frontend`.
Status: **Sprint 1 in progress** (accounts API done; login pages next). See `CONTRIBUTING.md` for the commit convention.

## Local setup

```bash
cp .env.example .env                 # then set DJANGO_SECRET_KEY
docker compose up -d db              # Postgres on localhost:5432

# API  (http://localhost:8000/api/health/)
cd backend
uv sync
uv run python manage.py migrate
uv run python manage.py runserver

# Frontend  (http://localhost:5173, proxies /api to Django)
cd frontend
npm install
npm run dev
```

Coming from Sprint 0? The user model changed, so reset the local database once
(this deletes all local data): `docker compose down -v && docker compose up -d db`, then migrate.

## Auth API

Auth requests must send `X-Requested-With: flashcards-web` and an `Origin` listed in
`CSRF_TRUSTED_ORIGINS` (browsers add `Origin` themselves).

| Endpoint                   | Body                | Success                                             |
| -------------------------- | ------------------- | --------------------------------------------------- |
| `POST /api/auth/register/` | `email`, `password` | 201: `access`, `user`; sets the refresh cookie      |
| `POST /api/auth/login/`    | `email`, `password` | 200: `access`, `user`; sets the refresh cookie      |
| `POST /api/auth/refresh/`  | none (cookie)       | 200: new `access` and cookie; 204 if not logged in  |
| `POST /api/auth/logout/`   | none (cookie)       | 204: token revoked, cookie cleared                  |
| `GET /api/me/`             | none (Bearer token) | 200: `id`, `email`, `is_staff`                      |

- Passwords are hashed with Argon2; minimum 10 characters plus Django's common-password,
  all-numeric and similarity checks.
- Access tokens last 15 minutes. The refresh token (7 days) is single-use, rotated on every
  refresh, and stored only in an `HttpOnly`, `SameSite=Strict` cookie.
- Logout revokes the refresh token; an access token already issued stays valid until it expires.
  Changing the password invalidates both immediately.
- Rate limits: login 5/min per address and email and 20/min per address, registration
  10/hour per address.

## Checks (same as CI)

```bash
cd backend  && uv run ruff check . && uv run ruff format --check . && uv run pytest
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

## Deploy (Railway API + Postgres, Vercel frontend)

1. **Railway**: New project, deploy this repo, set the service **Root Directory** to `backend`.
   In the service's **Settings**, confirm these are applied. `backend/railway.toml` only counts
   if the service's config file path is `/backend/railway.toml`, and Railway is retiring that
   file format, so entering them in the dashboard is the safer choice:

    | Setting            | Value                                                                                                                                                    |
    | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | Pre-deploy command | `python manage.py migrate --noinput`                                                                                                                     |
    | Start command      | `/bin/sh -c 'python manage.py collectstatic --noinput && exec gunicorn config.wsgi --bind 0.0.0.0:$PORT --workers 2 --access-logfile -'` |
    | Healthcheck path   | `/api/health/`                                                                                                                                           |

   Add the **PostgreSQL** plugin, then set these variables on the API service:

    | Variable               | Value                                                                               |
    | ---------------------- | ----------------------------------------------------------------------------------- |
    | `DJANGO_SECRET_KEY`    | long random string (`python -c "import secrets; print(secrets.token_urlsafe(60))"`) |
    | `DJANGO_DEBUG`         | `false`                                                                             |
    | `DJANGO_ALLOWED_HOSTS` | your Railway domain, e.g. `web-app-final-project-production.up.railway.app`         |
    | `DATABASE_URL`         | `${{Postgres.DATABASE_URL}}` (reference the plugin)                                 |
    | `CORS_ALLOWED_ORIGINS` | your exact Vercel URL, e.g. `https://flashcards.vercel.app` (no trailing slash)     |
    | `CSRF_TRUSTED_ORIGINS` | same as above (logins are refused from any other origin)                            |

    Optional: `DJANGO_ADMIN_ENABLED=true` to expose `/admin/` (off by default).

    Generate a public domain under Settings → Networking.

2. **Vercel**: import the repo, set **Root Directory** to `frontend` (Vite preset), and add
   `VITE_API_URL=https://your-api.up.railway.app/api`. `vercel.json` adds the SPA rewrite and security headers.
   If you use a custom API domain, update `connect-src` in `frontend/vercel.json`.
3. Redeploy the API after you know the Vercel URL (CORS), then check
   `https://your-api.up.railway.app/api/health/` returns `{"status":"ok","database":"ok"}`.

**One-time reset for Sprint 1** (deletes all data): right before the first Sprint 1 deploy,
empty the Railway database by running `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
against it, then deploy.

## Sprint 0 "done when"

- [ ] Deployed URL loads over HTTPS with zero console errors
- [ ] `/feedback-demo` shows a toast and a spinner from buttons
- [ ] CI is green
