# AI Flashcards with Spaced Repetition

Django + DRF API, PostgreSQL, React + TypeScript (Vite), Zustand. Monorepo: `/backend` and `/frontend`.
Status: **Sprint 1 complete** (accounts, sessions, roles and profile settings); Sprint 2 in progress (decks and cards). See `CONTRIBUTING.md` for the commit convention.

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

| Endpoint                       | Body                                               | Success                                            |
| ------------------------------ | -------------------------------------------------- | -------------------------------------------------- |
| `POST /api/auth/register/`     | `email`, `password`, optional `timezone`           | 201: `access`, `user`; sets the refresh cookie     |
| `POST /api/auth/login/`        | `email`, `password`                                | 200: `access`, `user`; sets the refresh cookie     |
| `POST /api/auth/refresh/`      | none (cookie)                                      | 200: new `access` and cookie; 204 if not logged in |
| `POST /api/auth/logout/`       | none (cookie)                                      | 204: token revoked, cookie cleared                 |
| `GET /api/me/`                 | none (Bearer token)                                | 200: the user and their settings (see below)       |
| `PATCH /api/me/`               | any of `display_name`, `timezone`, `daily_goal`    | 200: the updated user                              |
| `PUT /api/me/avatar/`          | multipart `avatar` (JPEG, PNG or WebP, up to 2 MB) | 200: the updated user                              |
| `GET /api/me/avatar/`          | none                                               | 200: the picture (256 px WebP); 404 if none        |
| `DELETE /api/me/avatar/`       | none                                               | 200: the updated user                              |
| `POST /api/me/password/`       | `current_password`, `new_password`                 | 200: new `access` and cookie (see below)           |
| `GET /api/moderation/summary/` | none (admin token)                                 | 200: `users`, `admins`; 403 for learners           |

- Passwords are hashed with Argon2; minimum 10 characters plus Django's common-password,
  all-numeric and similarity checks.
- Access tokens last 15 minutes. The refresh token (7 days) is single-use, rotated on every
  refresh, and stored only in an `HttpOnly`, `SameSite=Strict` cookie.
- Presenting an already-used refresh token more than 30 seconds later ends that login, so a stolen
  copy can't keep a session alive. Other devices stay logged in.
- Logout ends the session; an access token already issued stays valid until it expires.
  Changing the password invalidates both immediately.
- Rate limits: login 5/min per address and email and 20/min per address, registration
  10/hour per address, password change 5/min per account.

## Profile and settings

`user` (from register, login, refresh, `GET /api/me/` and every profile change) has `id`, `email`,
`is_staff`, `display_name`, `timezone`, `daily_goal`, `avatar_url` and `avatar_alt`.

- Email is the login and can't be changed. Display name is optional (50 characters at most).
  Timezone is an IANA name; the browser's own is saved at sign-up. Daily goal is a whole number
  from 1 to 500 (default 20).
- Pictures are decoded and re-drawn by the server as a 256 px square WebP (this removes metadata
  such as GPS location), and stored in Postgres. Files over 2 MB, other formats and images over
  25 megapixels are refused. Only the owner can fetch a picture, with their access token; the
  `?v=` in `avatar_url` changes with each upload.
- Changing the password needs the current one (5 attempts a minute per account). It logs out every
  other device and keeps this one signed in by returning a fresh session.
- Accounts made before profiles existed get theirs the first time they are read.

## Roles and permissions

- Endpoints require a login unless they opt out; a test fails if a new route is public by accident.
- **Admins** have `is_staff` set. They see the `/moderation` page. No API can grant the role.
  - Locally: `uv run python manage.py set_admin you@example.com` (add `--remove` to undo).
  - On Railway: open Postgres, **Data** tab, `accounts_user` table, and set `is_staff` on your row.
  - The API applies a change at once; the navigation updates after the page is reloaded.
- `apps/core/permissions.py` has `IsAdmin` and `IsOwner`. Views that use `IsOwner` should also
  filter their queryset to the signed-in user, so other people's objects return 404.

## Decks

| Endpoint                   | Body                              | Success                                       |
| -------------------------- | --------------------------------- | --------------------------------------------- |
| `GET /api/decks/`          | none                              | 200: your decks, most recently changed first  |
| `POST /api/decks/`         | `title`, optional `description`, `folder`, `tags` | 201: the deck                 |
| `GET /api/decks/{id}/`     | none                              | 200: the deck                                 |
| `PATCH /api/decks/{id}/`   | any of those fields               | 200: the deck                                 |
| `DELETE /api/decks/{id}/`  | none                              | 204                                           |

- All need a Bearer token. Anyone else's deck is a 404, for admins too.
- Titles: up to 100 characters, unique per person ignoring case. Descriptions: up to 500.
  Up to 200 decks per person.
- Text is stored as typed (HTML is not stripped) and only ever rendered as text. The server removes
  control and bidirectional-override characters (`apps/core/text.py`).
- Deleting an account deletes its decks, folders and tags, and deleting a deck deletes its cards.
- Each deck includes `card_count`, its `folder` (an id, or `null` for Unfiled) and its `tags`.
- Pages: `/decks` and `/decks/{id}` (signed-in users).

## Folders and tags

| Endpoint                    | Body   | Success                                   |
| --------------------------- | ------ | ----------------------------------------- |
| `GET /api/folders/`         | none   | 200: your folders A to Z, with `deck_count` |
| `POST /api/folders/`        | `name` | 201: the folder                           |
| `PATCH /api/folders/{id}/`  | `name` | 200: the folder                           |
| `DELETE /api/folders/{id}/` | none   | 204                                       |

- Folders are flat: a deck is in at most one, set with `folder` (an id, or `null`) on the deck.
  Names: up to 50 characters, unique per person ignoring case. Up to 50 folders per person.
- Someone else's folder is a 404, and giving a deck someone else's folder id is a 400 that looks
  the same as an id that doesn't exist.
- Tags are sent as a list of names in `tags` on the deck: up to 10 per deck, 30 characters each,
  repeats (in any capitalisation) merged. Leaving `tags` out of a PATCH keeps them; `[]` clears them.
  There is no tags endpoint: a tag exists while a deck uses it and is deleted with the last one.
  Tags are private to each person, so two people can use the same names.
- Cascade rules: deleting a folder keeps its decks and moves them to Unfiled; deleting a deck
  deletes its cards (and any tag only it used); deleting an account deletes everything it owns.
- The `/decks` page has a folder sidebar (`?folder=<id>` or `?folder=none` filters the list), a
  rename/delete for the open folder, and tag chips (each has a keyboard-operable remove button).

## Cards

| Endpoint (under `/api/decks/{deck}/`) | Body                        | Success                          |
| ------------------------------------- | --------------------------- | -------------------------------- |
| `GET cards/`                          | none                        | 200: the cards in deck order     |
| `POST cards/`                         | `front`, `back`, `hint?`    | 201: the card, added at the end  |
| `POST cards/bulk/`                    | `cards`: a list of the same | 201: the new cards (all or none) |
| `PUT cards/order/`                    | `ids`: every card id        | 204                              |
| `PATCH cards/{id}/`                   | any of the three fields     | 200: the card                    |
| `DELETE cards/{id}/`                  | none                        | 204                              |

- Front and back: up to 1,000 characters, line breaks kept. Hint: optional, up to 200, one line.
- Up to 500 cards per deck. Another person's deck or card is a 404.
- "Add many" takes one card per line, `front | back | hint`, or tab-separated rows.
- Cards can be reordered by dragging the handle (mouse, touch, or keyboard: Space, arrows, Space)
  or with "Move up" and "Move down".

## Study (spaced repetition)

Scheduling is SM-2 (`backend/apps/study/sm2.py`, a pure module with a test table). The buttons
Again / Hard / Good / Easy are quality 1 / 3 / 4 / 5. A pass (3+) gives intervals of 1 day, 6 days,
then the last interval times the ease factor; a fail starts over at 1 day and leaves ease alone.
A card is due at local midnight of its due day, in the timezone from your settings. New cards are
capped at 20 a day.

| Endpoint                   | Body / query                                     | Success                                              |
| -------------------------- | ------------------------------------------------ | ---------------------------------------------------- |
| `GET /api/study/due/`      | optional `deck`, `limit` (default 50, max 200)   | 200: `cards` (due first, oldest due first, then new), `counts`, `next_due_at`, `timezone` |
| `POST /api/study/review/`  | `card`, `quality` (1-5), `client_id` (a UUID)    | 201: the new schedule; 200 with `replayed: true` if that `client_id` was already saved |
| `GET /api/study/summary/`  | none                                             | 200: due and new counts, in total and per deck       |

Sending the same `client_id` again is safe, so a rating retried after a network error is never
counted twice. In the browser: Space flips the card, 1-4 rate it, and a card rated Again comes back
later in the same session.

## Search

| Endpoint                   | Query                                                               | Success                         |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------- |
| `GET /api/search/decks/`   | `q`, `tag`, `folder` (id or `none`), `due` (`due`, `new`, `later`), `page`, `page_size` (max 50) | 200: `count`, `page`, `pages`, `page_size`, `results` |
| `GET /api/search/cards/`   | the same, plus `deck`                                               | 200: the same shape             |

`q` is split into words and every word must appear (case-insensitive) in a deck's title,
description or tags, or in a card's front, back or hint. It is matched as plain text, so `%`, `_`,
quotes and SQL fragments mean nothing special. On Postgres, migration `decks/0004_search_indexes`
adds trigram indexes (when the `pg_trgm` extension can be created); on any other database, or if
that fails, search still works, just without the indexes.

## Progress (stats)

`GET /api/study/stats/?days=30` (7 to 365) returns reviews per day, accuracy, current and longest
streak, cards by maturity and today's goal progress. Days are the person's own local days (their
profile timezone). Accuracy = Good/Easy (quality 4 or 5) out of all ratings. Maturity: new (no
study state), learning (interval under 21 days), mature (21 days or more). A streak day is any
local day with at least one review. The page is `/progress`; Home shows a goal ring and the streak.

## Reminders

Settings has a daily goal (cards per day, any review counts), a reminder opt-in and an hour.
Reminders are sent by a management command meant to run **hourly**:

```bash
python manage.py send_reminders            # sends what is due now
python manage.py send_reminders --dry-run  # says who would get one
python manage.py send_reminders --now 2026-12-07T18:05:00+00:00   # pretend it is then
```

It emails each opted-in person at most once per local day, from their reminder hour up to 3 hours
later (so one missed run doesn't lose the day), and skips them if the goal is met or nothing is due.
On Railway add a cron service that runs the command with schedule `0 * * * *`.

| Variable | Meaning |
| --- | --- |
| `EMAIL_BACKEND` | Defaults to the console backend (mail is printed). For real mail use `django.core.mail.backends.smtp.EmailBackend`. |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS` | SMTP settings |
| `DEFAULT_FROM_EMAIL` | The sender |
| `FRONTEND_URL` | Base address for links in the email |

Every email has an unsubscribe link (`/unsubscribe?token=...`) that needs no login. The token is
signed and valid for a year; unsubscribing is a POST so mail scanners that open links can't do it.
Note: addresses are not verified at sign-up, so the unsubscribe link is the safeguard.

## Import and export (CSV)

- `GET /api/export/decks/` all decks, or `?deck=<id>` one. Streamed CSV (UTF-8 with BOM).
- `POST /api/import/decks/preview/` (multipart `file`) reports what would happen and saves nothing.
- `POST /api/import/decks/` imports the same file, all or nothing.

Columns: `deck, description, folder, tags, front, back, hint`. Only `deck`, `front`, `back` are
required; order does not matter. Tags are separated by `;` (a literal `;` or `\` is escaped with a
backslash). A row with only a deck title makes an empty deck. Review history is not exported and
imported cards start as new. A title you already have becomes `Title (2)`; nothing is overwritten.

Limits: `.csv` only, 2 MiB, 5,000 rows, 500 cards per deck, 200 decks and 50 folders per person,
10 tags per deck. Problems come back as a list of `{row, column, message}` (first 50) with
status 200 and `ok: false`; a wrong file type is 400 and an oversized upload is 413.

Safety: cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` on export so a
spreadsheet shows them as text (the import removes that one `'` again, so a round trip is exact).
Imported text is stored as plain text, control and bidi characters are removed, and the file is
never parsed by anything other than Python's `csv` module.

## AI card generation (`/generate`)

`POST /api/ai/cards/` `{notes, count}` returns suggested cards (`front`, `back`, `hint`); nothing is saved until the user reviews them on the Generate page (edit, accept or reject each) and saves the accepted ones through `POST /api/decks/<id>/cards/bulk/`.

- The OpenAI key lives only in the backend environment: `AI_API_KEY`, `AI_MODEL` (see `.env.example`). With no key the endpoint returns 503 and no quota is charged.
- Limits: notes length cap, per-user rate limit, and a daily quota counted in the user's own day. The quota is reserved before the call and refunded on any failure.
- The model must answer in strict JSON; output is validated (shape, text cleaned, duplicates and invalid cards dropped). If nothing usable is left the user gets `ai_bad_output`.
- Errors: `ai_timeout` 504, `ai_unavailable` 503 (suggests adding cards by hand), `ai_bad_output` 502, `ai_quota` 429.
- Prompt injection: notes are sent as data inside `<notes>` (a closing tag in the notes is neutralised), the model's output is only ever shown as text, and notes are never logged.
- Demos without a key: `AI_PROVIDER=fake` works only when `DEBUG` is on.

## Sharing, cloning and reports

- `POST/DELETE /api/decks/<id>/share/` publishes (new unguessable slug) or revokes (old link stops working for good). Decks an admin unpublished cannot be re-shared until an admin restores them.
- `GET /api/decks/shared/<slug>/` is public (no login): an allowlist of title, description, tags, author display name, cards (front/back/hint) and counts. Unknown, private, revoked and locked decks are all 404.
- `POST /api/decks/shared/<slug>/clone/` (login required) copies the cards, not review history, into a private deck with attribution. A second clone returns the existing copy. Visitors who are not signed in are sent to register/login and back.
- `POST /api/decks/shared/<slug>/report/` `{reason, details}`; one open report per user per deck.
- Admin only: `GET /api/moderation/reports/`, `.../<id>/dismiss/`, `.../<id>/unpublish/` (note required), and restore. The owner gets an in-app notice (`GET /api/notices/`) and an email.
- Link previews: `frontend/middleware.ts` puts Open Graph tags into `/s/<slug>` for crawlers; the app sets them itself too.

## Demo data

```bash
cd backend
SEED_DEMO_PASSWORD='choose-a-strong-one' uv run python manage.py seed
```

Creates `demo@example.com` (change with `SEED_DEMO_EMAIL`) with 3 decks and 40 cards, in the folders
Languages and Geography (one deck is left unfiled) and with tags. The content is in
`apps/decks/seed_data.py`.

- The password is only read from the environment, and must pass the same checks as a sign-up.
- Safe to run again: anything already there is left alone, so nothing is duplicated and edits
  survive. `--reset` deletes the demo user's decks, folders and tags and rebuilds them.
- Only works on a non-admin demo account, and refuses to run when `DJANGO_DEBUG` is off unless
  `--allow-production` is given (that is how it will be used for the live demo in Sprint 6).

## Sessions in the frontend

- Pages: `/register`, `/login`, `/account` (profile, picture and password; signed-in users) and
  `/moderation` (admins).
- The browser only ever calls `/api` on its own domain: Vite proxies it to Django in development,
  and `frontend/middleware.ts` forwards it to Railway on Vercel. This keeps the refresh cookie
  first-party.
- The access token is held in memory only. A page load restores the session from the cookie, and an
  expired access token is refreshed once before the request is retried.
- When the session can no longer be refreshed, the user is sent to `/login` with a message and
  returned to the same page after logging in.
- Logging in or out in one tab updates the other open tabs.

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
    | Pre-deploy command | `python manage.py migrate --noinput` (click **Add pre-deploy step** under Start Command to show the field)                                               |
    | Start command      | `/bin/sh -c 'python manage.py collectstatic --noinput && exec gunicorn config.wsgi --bind 0.0.0.0:$PORT --workers 2 --access-logfile -'`                 |
    | Healthcheck path   | `/api/health/`                                                                                                                                           |

   Railway stages dashboard changes: deploy them from the banner that appears.

   Add the **PostgreSQL** plugin, then set these variables on the API service:

    | Variable               | Value                                                                               |
    | ---------------------- | ----------------------------------------------------------------------------------- |
    | `DJANGO_SECRET_KEY`    | long random string (`python -c "import secrets; print(secrets.token_urlsafe(60))"`) |
    | `DJANGO_DEBUG`         | `false`                                                                             |
    | `DJANGO_ALLOWED_HOSTS` | your Railway domain and `healthcheck.railway.app` (comma separated)                 |
    | `PROXY_SHARED_SECRET`  | long random string (`openssl rand -hex 32`); use the same value on Vercel           |
    | `DATABASE_URL`         | `${{Postgres.DATABASE_URL}}` (reference the plugin)                                 |
    | `CORS_ALLOWED_ORIGINS` | your exact Vercel URL, e.g. `https://flashcards.vercel.app` (no trailing slash)     |
    | `CSRF_TRUSTED_ORIGINS` | same as above (logins are refused from any other origin)                            |

    Optional: `DJANGO_ADMIN_ENABLED=true` to expose `/admin/` (off by default).

    Generate a public domain under Settings → Networking.

2. **Vercel**: import the repo and set **Root Directory** to `frontend` (Vite preset). Add the
   environment variable `PROXY_SHARED_SECRET` with the same value as on Railway, so rate limits
   see each visitor's own IP address. No `VITE_` variables are needed. If your Railway domain is
   different, change `API_ORIGIN` in `frontend/middleware.ts`. `vercel.json` adds the SPA rewrite
   and security headers. A variable change applies from the next deployment.
3. Check `https://your-app.vercel.app/api/health/` returns `{"status":"ok","database":"ok"}`,
   then register and log in. Logins work only on origins listed in `CSRF_TRUSTED_ORIGINS`, so
   Vercel preview URLs are refused.

## Sprint 0 "done when"

- [ ] Deployed URL loads over HTTPS with zero console errors
- [ ] `/feedback-demo` shows a toast and a spinner from buttons
- [ ] CI is green
