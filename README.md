# AI Flashcards with Spaced Repetition

Flashcards that schedule themselves. Build decks, review them on an SM-2 spaced-repetition
schedule, generate cards from pasted notes with AI, and share decks with a public link. Admins
moderate reported decks.

Django + DRF API, PostgreSQL, React + TypeScript (Vite), Zustand. Monorepo: `/backend` and `/frontend`.
Live: <https://web-app-final-project.vercel.app> (API on Railway). See `CONTRIBUTING.md` for the commit convention.

**Contents:** [Screenshots](#screenshots) · [The 15 features](#the-15-features) ·
[Local setup](#local-setup) · [Environment variables](#environment-variables) ·
[Checks](#checks-same-as-ci) · [Architecture](#architecture) ·
[Deploy](#deploy-railway-api--postgres-vercel-frontend) · [API reference](#api-and-feature-reference)

## Screenshots

Taken from the deployed app. Select a picture to see it full size.

<table>
<tr>
<td width="50%" valign="top">
<b>Home</b><br>
<a href="screenshots/home.png"><img src="screenshots/home.png" alt="Home page with the daily goal ring, streak, and cards linking to study, decks and account"></a>
</td>
<td width="50%" valign="top">
<b>Decks, folders and search</b><br>
<a href="screenshots/decks.png"><img src="screenshots/decks.png" alt="Decks page with a folder sidebar, search box, tag and study status filters, and two decks"></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b>Edit a deck, its folder and tags</b><br>
<a href="screenshots/edit_deck.png"><img src="screenshots/edit_deck.png" alt="Edit deck dialog with title, description, folder and tags fields"></a>
</td>
<td width="50%" valign="top">
<b>Cards and sharing</b><br>
<a href="screenshots/share_deck.png"><img src="screenshots/share_deck.png" alt="Deck page listing cards with move, edit and delete buttons, behind a confirmation to make the deck public"></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b>Study: question</b><br>
<a href="screenshots/study_question.png"><img src="screenshots/study_question.png" alt="Study session showing a question card with Show hint and Show answer buttons"></a>
</td>
<td width="50%" valign="top">
<b>Study: answer and rating</b><br>
<a href="screenshots/study_answer.png"><img src="screenshots/study_answer.png" alt="Flipped card showing the answer, with Again, Hard, Good and Easy rating buttons"></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b>Generate cards from notes</b><br>
<a href="screenshots/generate_notes.png"><img src="screenshots/generate_notes.png" alt="Generate page with a notes box, a card count selector and the remaining daily quota"></a>
</td>
<td width="50%" valign="top">
<b>CSV import and export</b><br>
<a href="screenshots/import_and_export.png"><img src="screenshots/import_and_export.png" alt="Import and export page with an Export all decks button and a CSV file picker"></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b>Progress dashboard</b><br>
<a href="screenshots/progress.png"><img src="screenshots/progress.png" alt="Progress page with the daily goal, streaks, accuracy, reviews per day chart and card maturity"></a>
</td>
<td width="50%" valign="top">
<b>Account and settings</b><br>
<a href="screenshots/settings.png"><img src="screenshots/settings.png" alt="Account page with picture, display name, timezone, daily goal, reminder option and password change"></a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<b>Sign up</b><br>
<a href="screenshots/register.png"><img src="screenshots/register.png" alt="Create your account form with email, password and password confirmation"></a>
</td>
<td width="50%" valign="top">
<b>Log in</b><br>
<a href="screenshots/login.png"><img src="screenshots/login.png" alt="Log in form with email and password"></a>
</td>
</tr>
</table>

## The 15 features

| #   | Feature                          | Page                    | Screenshot                                                                                   |
| --- | -------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| F1  | Accounts: register, log in, out  | `/register`, `/login`   | [Sign up](screenshots/register.png), [Log in](screenshots/login.png)                         |
| F2  | Profile and settings             | `/account`              | [Account](screenshots/settings.png)                                                          |
| F3  | Decks                            | `/decks`                | [Decks](screenshots/decks.png), [Edit deck](screenshots/edit_deck.png) |
| F4  | Cards                            | `/decks/:id`            | [Deck page](screenshots/share_deck.png) |
| F5  | Folders and tags                 | `/decks`                | [Decks](screenshots/decks.png), [Edit deck](screenshots/edit_deck.png) |
| F6  | Search and filter                | `/decks`                | [Decks](screenshots/decks.png)                                                               |
| F7  | Review session                   | `/study`                | [Question](screenshots/study_question.png), [Answer](screenshots/study_answer.png)           |
| F8  | Spaced repetition (SM-2)         | `/study`                | [Rating buttons](screenshots/study_answer.png)                                               |
| F9  | Progress dashboard               | `/progress`             | [Progress](screenshots/progress.png)                                                         |
| F10 | AI card generation               | `/generate`             | [Generate](screenshots/generate_notes.png)                                                   |
| F11 | CSV import and export            | `/import`               | [Import and export](screenshots/import_and_export.png) |
| F12 | Public deck sharing              | `/decks/:id`, `/s/:slug` | [Share a deck](screenshots/share_deck.png) |
| F13 | Clone a shared deck              | `/s/:slug`              |                                                                                              |
| F14 | Reports and moderation           | `/s/:slug`, `/moderation` |                                                                                            |
| F15 | Daily goal and email reminders   | `/account`, `/`         | [Home](screenshots/home.png), [Account](screenshots/settings.png)                            |

### Accounts and profile

**F1. Register, log in, log out.** Sign up with an email and a password of at least 10 characters.
Passwords are hashed with Argon2, and common or all-numeric ones are refused. A session survives a
page reload, and logging out in one tab updates the others.

**F2. Profile and settings.** Set a display name, profile picture (JPEG, PNG or WebP up to 2 MB),
timezone and daily goal, and change your password. The timezone decides when your study day starts
and ends. Changing the password logs out your other devices.

### Building and organising decks

**F3. Decks.** Create, edit and delete decks with a title and optional description. Only the owner
can open a private deck; anyone else gets "not found", admins included.

**F4. Cards.** Inside a deck, add, edit, delete and reorder cards. Each has a front, a back and an
optional hint. Add them one at a time, or many at once with one `front | back | hint` per line.
Reorder by dragging (mouse, touch or keyboard) or with "Move up" and "Move down".

**F5. Folders and tags.** Put a deck in one folder, and give it up to 10 tags. Deleting a folder
keeps its decks and moves them to "Unfiled".

**F6. Search and filter.** Search deck titles, descriptions, tags and card text. Narrow the results
by tag, folder or study status (due, new or later).

### Studying

**F7. Review session.** Study one deck, or everything that is due. Cards flip with an animation and
can show a hint. Press `Space` to flip and `1` to `4` to rate. A card rated Again comes back before
the session ends.

**F8. Spaced repetition.** The SM-2 algorithm uses your rating (Again, Hard, Good or Easy) to pick
the next review date: 1 day, then 6 days, then longer each time, scaled by how easy the card is for
you. A failed card starts over at 1 day. Up to 20 new cards are introduced per day.

**F9. Progress dashboard.** Shows today's goal, current and longest streak, accuracy, a chart of
reviews per day (also available as a table) and how many cards are new, learning or mature.

### AI and importing

**F10. AI card generation.** Paste up to 8,000 characters of notes and ask for up to 20 cards. Edit,
accept or reject each suggestion; nothing is saved until you choose. There is a daily limit per
person (20 by default), and the API key stays on the server.

**F11. CSV import and export.** Export one deck or all of them. Importing shows a preview of what
will happen and any problem rows before anything is saved. Nothing existing is overwritten.

### Sharing and moderation

**F12. Public sharing.** On a deck's page, make it public to get a hard-to-guess link that works
without an account. Visitors can read but not edit. Turning sharing off kills the old link.

**F13. Clone a shared deck.** A signed-in user can copy a shared deck into their own private decks,
with credit to the author. Review history is not copied.

**F14. Report and moderate.** Users can report a shared deck. Admins review reports on
`/moderation` and can dismiss them, unpublish a deck (the owner is told why) or restore it.

### Staying on track

**F15. Daily goal and email reminders.** Choose how many cards to study each day (1 to 500, default
20). The home page shows your progress toward it. Opt in to one reminder email a day at an hour you
pick; it is skipped if you met the goal or nothing is due, and every email has an unsubscribe link.

## Local setup

You need:

- [Git](https://git-scm.com/)
- [Docker](https://docs.docker.com/get-docker/) for the database (or your own PostgreSQL 16)
- [uv](https://docs.astral.sh/uv/) and Python 3.10 or newer (CI uses 3.12)
- [Node.js](https://nodejs.org/) 22, with npm

### 1. Get the code and configure it

```bash
git clone https://github.com/christiannngg/web-app-final-project.git
cd web-app-final-project
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(60))"
```

Open `.env` and set `DJANGO_SECRET_KEY` to the string that last command printed. The other defaults
work for local development.

### 2. Start the database and the API (terminal 1)

```bash
docker compose up -d db              # Postgres on localhost:5432
cd backend
uv sync
uv run python manage.py migrate
uv run python manage.py runserver    # keeps running
```

<http://localhost:8000/api/health/> should show `{"status":"ok","database":"ok"}`.

If you use your own PostgreSQL, skip the Docker line and point `DATABASE_URL` in `.env` at it.

### 3. Start the frontend (terminal 2, from the repository root)

```bash
cd frontend
npm install
npm run dev                          # keeps running
```

Open <http://localhost:5173> and sign up. The dev server forwards `/api` to Django.

### 4. Optional extras (from `backend/`)

- **Demo data** (3 decks, 40 cards, account `demo@example.com`):

  ```bash
  SEED_DEMO_PASSWORD='choose-a-strong-one' uv run python manage.py seed --share
  ```

  `--share` also publishes one deck and prints its public link, to try F12 to F14.
- **AI generation:** set `AI_API_KEY` in `.env` to an OpenAI key. To try it without a key, set
  `AI_PROVIDER=fake` (works only with `DJANGO_DEBUG=true`). Restart the API after editing `.env`.
- **Admin account** (for `/moderation`): `uv run python manage.py set_admin you@example.com`
  after signing up with that address, then reload the page.
- **Reminder emails:** `uv run python manage.py send_reminders` sends what is due. In development
  the email is printed in the terminal.

## Environment variables

Backend (`.env`, see `.env.example`):

| Variable                                          | Purpose                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| `DJANGO_SECRET_KEY`                               | Required. The app refuses to start in production without it.            |
| `DJANGO_DEBUG`                                    | `true` in dev only. Off turns on HTTPS redirect, HSTS and secure cookies. |
| `DJANGO_ALLOWED_HOSTS`                            | Comma separated hosts.                                                  |
| `DATABASE_URL`                                    | Postgres URL. Required in production.                                   |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`    | The exact frontend origin(s), no trailing slash.                        |
| `PROXY_SHARED_SECRET`                             | Same value on Railway and Vercel (real client IPs for rate limits).     |
| `DJANGO_ADMIN_ENABLED`                            | Exposes `/admin/` when `true` (off by default in production).           |
| `AI_API_KEY`, `AI_MODEL`, `AI_DAILY_QUOTA_PER_USER`, `AI_PROVIDER` | Card generation. Key stays on the server.              |
| `EMAIL_BACKEND`, `EMAIL_HOST*`, `DEFAULT_FROM_EMAIL`, `FRONTEND_URL` | Reminder emails (console backend in dev).            |
| `SEED_DEMO_PASSWORD`, `SEED_DEMO_EMAIL`           | Only for the `seed` command.                                            |

Frontend (Vercel): `PROXY_SHARED_SECRET` only. No `VITE_` variables, so no secrets reach the bundle.

## Checks (same as CI)

```bash
# each line starts from the repository root; Postgres must be running
(cd backend  && uv run ruff check . && uv run ruff format --check . && uv run pytest)
(cd frontend && npm run lint && npm run typecheck && npm test && npm run build)
```

CI runs without a `.env` file. With one present, the test
`test_production_refuses_to_start_without_a_secret_key_or_database` fails locally, because Django
reads the secret key from the file.

Extra audit scripts:

```bash
bash scripts/secrets_scan.sh                          # env files, git history, tree
BUNDLE_DIR=frontend/dist bash scripts/secrets_scan.sh --bundle   # after npm run build
python scripts/smoke.py https://your-app.vercel.app --share-slug AbC123xyz
bash scripts/backup_db.sh --check                     # then without --check to dump
node frontend/scripts/audit-live.mjs https://your-app.vercel.app   # browser audit (needs Playwright)
```

## Architecture

```text
Browser  --HTTPS-->  Vercel (static React app + middleware.ts)
                        |  /api/*  proxied, adds PROXY_SHARED_SECRET so the API sees real client IPs
                        v
                     Railway: Django + DRF (gunicorn)  -->  PostgreSQL
                        ^                                   (decks, cards, review logs, avatars)
                        |  server-side only
                     OpenAI (card generation)   SMTP (reminders)
```

- `backend/apps/`: `accounts` (users, sessions, avatars), `decks` (decks, cards, folders, tags),
  `study` (SM-2, reviews, stats, reminders), `search`, `portability` (CSV), `ai`, `sharing`
  (public links, clones, reports, moderation), `core` (permissions, throttles, seed, API docs).
- `frontend/src/`: `pages/`, `components/`, `stores/` (Zustand), `api/` (client with single-flight
  token refresh), `lib/`.
- Sessions: a 15-minute access token kept in memory, plus a single-use refresh token in an
  `HttpOnly`, `SameSite=Strict` cookie. A reply that was lost on the way can be retried within
  5 seconds; replaying a stolen token later ends the whole login.
- API reference: `docs/openapi.yaml` (OpenAPI 3, generated by drf-spectacular, kept up to date by a
  test). Regenerate with `uv run python manage.py spectacular --file ../docs/openapi.yaml`.

## Security summary

- Argon2 password hashes; short-lived access tokens; single-use rotating refresh tokens.
- Every route needs a login unless listed as public; tests cover unauthenticated, wrong-user and
  non-admin requests on all of them (`apps/core/tests/test_security_matrix.py`).
- SQL-injection and XSS payload suites, JSON-only request bodies, CSV formula-injection guard.
- HTTPS redirect, HSTS, nosniff, frame denial, strict CSP (no inline scripts) and CORS limited to
  the frontend origin.
- Throttles on login, registration, password change, AI, import/export, sharing, clone and reports,
  each verified to return 429 (`test_throttles_enforced.py`).
- Dependency audits (`npm audit`, `pip-audit`) and secret scans are part of the checklist above.

## Maintenance

- `python manage.py housekeeping` (daily): deletes expired refresh tokens and old dismissed notices
  (`--dry-run` to preview).
- `python manage.py send_reminders` (hourly): sends due reminder emails.
- Deployment steps, cron setup, backups and the demo script: `docs/RUNBOOK.md`.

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

## API and feature reference

### Auth API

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

### Profile and settings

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

### Roles and permissions

- Endpoints require a login unless they opt out; a test fails if a new route is public by accident.
- **Admins** have `is_staff` set. They see the `/moderation` page. No API can grant the role.
  - Locally: `uv run python manage.py set_admin you@example.com` (add `--remove` to undo).
  - On Railway: open Postgres, **Data** tab, `accounts_user` table, and set `is_staff` on your row.
  - The API applies a change at once; the navigation updates after the page is reloaded.
- `apps/core/permissions.py` has `IsAdmin` and `IsOwner`. Views that use `IsOwner` should also
  filter their queryset to the signed-in user, so other people's objects return 404.

### Decks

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

### Folders and tags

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

### Cards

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

### Study (spaced repetition)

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

### Search

| Endpoint                   | Query                                                               | Success                         |
| -------------------------- | ------------------------------------------------------------------- | ------------------------------- |
| `GET /api/search/decks/`   | `q`, `tag`, `folder` (id or `none`), `due` (`due`, `new`, `later`), `page`, `page_size` (max 50) | 200: `count`, `page`, `pages`, `page_size`, `results` |
| `GET /api/search/cards/`   | the same, plus `deck`                                               | 200: the same shape             |

`q` is split into words and every word must appear (case-insensitive) in a deck's title,
description or tags, or in a card's front, back or hint. It is matched as plain text, so `%`, `_`,
quotes and SQL fragments mean nothing special. On Postgres, migration `decks/0004_search_indexes`
adds trigram indexes (when the `pg_trgm` extension can be created); on any other database, or if
that fails, search still works, just without the indexes.

### Progress (stats)

`GET /api/study/stats/?days=30` (7 to 365) returns reviews per day, accuracy, current and longest
streak, cards by maturity and today's goal progress. Days are the person's own local days (their
profile timezone). Accuracy = Good/Easy (quality 4 or 5) out of all ratings. Maturity: new (no
study state), learning (interval under 21 days), mature (21 days or more). A streak day is any
local day with at least one review. The page is `/progress`; Home shows a goal ring and the streak.

### Reminders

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

### Import and export (CSV)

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

### AI card generation (`/generate`)

`POST /api/ai/cards/` `{notes, count}` returns suggested cards (`front`, `back`, `hint`); nothing is saved until the user reviews them on the Generate page (edit, accept or reject each) and saves the accepted ones through `POST /api/decks/<id>/cards/bulk/`.

- The OpenAI key lives only in the backend environment: `AI_API_KEY`, `AI_MODEL` (see `.env.example`). With no key the endpoint returns 503 and no quota is charged.
- Limits: notes length cap, per-user rate limit, and a daily quota counted in the user's own day. The quota is reserved before the call and refunded on any failure.
- The model must answer in strict JSON; output is validated (shape, text cleaned, duplicates and invalid cards dropped). If nothing usable is left the user gets `ai_bad_output`.
- Errors: `ai_timeout` 504, `ai_unavailable` 503 (suggests adding cards by hand), `ai_bad_output` 502, `ai_quota` 429.
- Prompt injection: notes are sent as data inside `<notes>` (a closing tag in the notes is neutralised), the model's output is only ever shown as text, and notes are never logged.
- Demos without a key: `AI_PROVIDER=fake` works only when `DEBUG` is on.

### Sharing, cloning and reports

- `POST/DELETE /api/decks/<id>/share/` publishes (new unguessable slug) or revokes (old link stops working for good). Decks an admin unpublished cannot be re-shared until an admin restores them.
- `GET /api/decks/shared/<slug>/` is public (no login): an allowlist of title, description, tags, author display name, cards (front/back/hint) and counts. Unknown, private, revoked and locked decks are all 404.
- `POST /api/decks/shared/<slug>/clone/` (login required) copies the cards, not review history, into a private deck with attribution. A second clone returns the existing copy. Visitors who are not signed in are sent to register/login and back.
- `POST /api/decks/shared/<slug>/report/` `{reason, details}`; one open report per user per deck.
- Admin only: `GET /api/moderation/reports/`, `.../<id>/dismiss/`, `.../<id>/unpublish/` (note required), and restore. The owner gets an in-app notice (`GET /api/notices/`) and an email.
- Link previews: `frontend/middleware.ts` puts Open Graph tags into `/s/<slug>` for crawlers; the app sets them itself too.

### Demo data (seed)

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
  `--allow-production` is given (use that to load demo data on the live site).

### Sessions in the frontend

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
