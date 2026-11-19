# AI Flashcards with Spaced Repetition

Django + DRF API, PostgreSQL, React + TypeScript (Vite), Zustand. Monorepo: `/backend` and `/frontend`.
Status: **Sprint 0** (deployable, secure, responsive shell). See `CONTRIBUTING.md` for the commit convention.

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

## Checks (same as CI)

```bash
cd backend  && uv run ruff check . && uv run ruff format --check . && uv run pytest
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

## Deploy (Railway API + Postgres, Vercel frontend)

1. **Railway**: New project, deploy this repo, set the service **Root Directory** to `backend`
   (it picks up `backend/railway.toml`: migrate, collectstatic, gunicorn, health check `/api/health/`).
   Add the **PostgreSQL** plugin, then set these variables on the API service:

    | Variable               | Value                                                                               |
    | ---------------------- | ----------------------------------------------------------------------------------- |
    | `DJANGO_SECRET_KEY`    | long random string (`python -c "import secrets; print(secrets.token_urlsafe(60))"`) |
    | `DJANGO_DEBUG`         | `false`                                                                             |
    | `DJANGO_ALLOWED_HOSTS` | your Railway domain, e.g. `your-api.up.railway.app`                                 |
    | `DATABASE_URL`         | `${{Postgres.DATABASE_URL}}` (reference the plugin)                                 |
    | `CORS_ALLOWED_ORIGINS` | your exact Vercel URL, e.g. `https://flashcards.vercel.app` (no trailing slash)     |
    | `CSRF_TRUSTED_ORIGINS` | same as above                                                                       |

    Generate a public domain under Settings → Networking.

2. **Vercel**: import the repo, set **Root Directory** to `frontend` (Vite preset), and add
   `VITE_API_URL=https://your-api.up.railway.app/api`. `vercel.json` adds the SPA rewrite and security headers.
   If you use a custom API domain, update `connect-src` in `frontend/vercel.json`.
3. Redeploy the API after you know the Vercel URL (CORS), then check
   `https://your-api.up.railway.app/api/health/` returns `{"status":"ok","database":"ok"}`.

## Sprint 0 "done when"

- [ ] Deployed URL loads over HTTPS with zero console errors
- [ ] `/feedback-demo` shows a toast and a spinner from buttons
- [ ] CI is green
