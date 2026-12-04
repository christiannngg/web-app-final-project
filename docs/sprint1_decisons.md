# Sprint 1 decisions and status (updated 2026-12-03)

## Approved by Christian

- Databases (Railway and local) may be wiped for the custom user model; they held no data.
- Email + password login; display name lives on Profile.
- Refresh token in an httpOnly cookie, access token in memory; Vercel proxies `/api` to Railway.
- Avatars: resized to 256px, stored in Postgres.
- Access 15 min, refresh 7 days (rotated, blacklisted); min password 10; `/admin/` off in production by default.
- Settings: timezone auto-detected from the browser, daily goal default 20 (1-500), email read-only.
- Out of scope: email verification, password reset.
- Workflow: one chunk at a time; Chris reviews, commits and merges.

## Chunk status

1. S1-1 backend: merged (PR #1), deployed and verified (Argon2 hash seen in the database).
2. S1-1 frontend: merged (PR #2), deployed; Chris reports it works.
3. S1-2 session expiry: merged; Chris reports the live check passes.
4. S1-4 permissions: merged (PR #4).
5. S1-3 profile and settings: written into the local repo 2026-12-03, NOT yet committed or deployed (39 files). Locally: 186 backend and 119 frontend tests pass, lint, typecheck, build, and a real-browser run (upload, password change, other device logged out). After it is merged and checked live: tag `v0.2`.

## Chunk 2 design

- `frontend/middleware.ts` (Vercel Routing Middleware) proxies `/api/*` to Railway; `API_ORIGIN` is hardcoded there.
- Visitor IP for rate limits travels in `X-Client-IP`, trusted by Django only with `X-Origin-Secret` = `PROXY_SHARED_SECRET` (set on both Vercel and Railway). `VITE_API_URL` is not used.
- Session calls are serialized across tabs (Web Locks) and tabs sync via BroadcastChannel.
- The browser logs its own console line for expected 4xx responses (wrong password, expired token). Normal page loads log nothing.

## S1-2 design

- Each login has a session id (`sid` claim) kept through refresh rotation.
- A used refresh token presented again after 30 s ends that session only (RFC 9700 §4.14.2); within 30 s it is just refused. Logout with a stale token also ends the session.
- A rejected saved session on page load shows the "session expired" message.
- Sessions slide: each refresh gives a new 7 days. A 30-day absolute maximum was offered and not requested.

## S1-4 design

- Admin = `is_staff`. No API can set it; grant with `manage.py set_admin <email>` locally or by editing `accounts_user.is_staff` in Railway's Data tab.
- `apps/core/permissions.py`: `IsAdmin`, `IsOwner` (view sets `owner_field`; compose as `IsAdmin | IsOwner`). In S2, also scope querysets to `request.user` so other users' decks are 404.
- Admin-only `GET /api/moderation/summary/` and `/moderation` page (account totals and empty state) are placeholders for the S6 moderation queue.
- `test_route_security.py` fails if a new API route is public and not on its allowlist.

## S1-3 design

- `Profile` (one per user: display_name <=50, timezone IANA, daily_goal 1-500, avatar bytes + avatar_updated_at). Created at registration; older accounts get one on first read (`profile_for`). New deps: Pillow, tzdata.
- `user` object (login, register, refresh, /me/) now carries display_name, timezone, daily_goal, avatar_url, avatar_alt. `PATCH /me/` cannot change email or role.
- Avatar: `PUT/GET/DELETE /api/me/avatar/`. Server decodes and redraws as 256px square WebP (strips EXIF/GPS); refuses >2 MB, non JPEG/PNG/WebP, >25 megapixels. Owner only; fetched with the Bearer token and shown from a blob URL; `?v=` in avatar_url busts the cache. AvatarView ignores the Accept header (a browser asking for image/* got 406 before).
- `POST /api/me/password/` (current + new, 5/min per account): changes the hash, which invalidates every old token (CHECK_REVOKE_TOKEN), and returns a fresh session so this device stays logged in; other devices are logged out.
- API client: FormData bodies (no JSON content type) and `responseType: "blob"`.
- Vercel Routing Middleware documents a 4 MB request-body limit; uploads are capped at 2 MB, so they fit.

## Later

- Expired refresh-token rows pile up in the database; run `manage.py flushexpiredtokens` periodically (Sprint 6 hardening at the latest).
- Other people's avatars are not served yet (needed when decks are shared, Sprint 6 at the latest).

## Platform notes

- Railway "Config as Code" (`railway.toml`) is deprecated; docs give a 2027-01-01 cutoff. Set deploy commands in the dashboard.
- Variable changes: Railway stages them until deployed; Vercel applies them only to new deployments.
- Question still open: final due date.
