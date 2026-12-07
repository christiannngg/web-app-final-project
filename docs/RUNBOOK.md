# Production runbook and demo script

Run these in order after the Sprint 6 branch is merged and deployed. Paste any failing output back.

## 1. One-time production setup (Railway)

Use the Railway CLI (`railway link`, then `railway run ...`) or the service's shell.

1. Migrate (the pre-deploy step does this too): `python manage.py migrate --noinput`
2. Seed demo data and publish one deck:
   `SEED_DEMO_PASSWORD='<strong password>' python manage.py seed --allow-production --share`
   Note the printed `/s/<slug>` link: it is the public deck for the demo.
3. Make yourself admin: `python manage.py set_admin you@example.com`
4. Scheduled jobs (Railway cron services, same repo and variables):
   - hourly: `python manage.py send_reminders`
   - daily: `python manage.py housekeeping`
5. Confirm variables: `DJANGO_DEBUG=false`, `DJANGO_SECRET_KEY`, `DATABASE_URL`, `CORS_ALLOWED_ORIGINS`,
   `CSRF_TRUSTED_ORIGINS`, `PROXY_SHARED_SECRET` (same on Vercel), `AI_API_KEY`, and SMTP values if you
   want real reminder emails.

## 2. Backup

```bash
DATABASE_URL='<Railway public Postgres URL>' bash scripts/backup_db.sh --check
```

Keep the file private (`backups/` is git-ignored). Take another one right before the demo.

## 3. Automated checks against the live site

```bash
python scripts/smoke.py https://your-app.vercel.app --share-slug <slug> --login demo@example.com
BUNDLE_DIR=frontend/dist bash scripts/secrets_scan.sh --bundle     # after npm run build
cd frontend && npm i --no-save playwright && npx playwright install chromium
DEMO_PASSWORD='...' node scripts/audit-live.mjs https://your-app.vercel.app \
  --email demo@example.com --share-slug <slug> --shots ../docs/screenshots
```

`audit-live.mjs` was written but not run in the build environment; if it trips on a selector, send me
the output. Then run **Lighthouse** (Chrome DevTools > Lighthouse > Accessibility) on `/`, `/login`,
`/decks`, `/study`, `/progress`, `/generate`, `/import`, `/account` and the public deck. Target: 90+.

## 4. Cold start

Railway free tier sleeps. Open `https://your-app.vercel.app/api/health/` a minute before the demo and
again just before you start. `smoke.py` prints the first-response time.

## 5. Demo script (about 8 minutes)

For each feature: do the happy path, then one bad input, then show the empty state.

| #   | Feature        | Show                                         | Bad input / empty state                                  |
| --- | -------------- | -------------------------------------------- | -------------------------------------------------------- |
| F1  | Auth           | Register a new user, log out, log in         | Short password, wrong password, existing email           |
| F2  | Profile        | Change name, timezone, avatar                | Upload a .txt as avatar; display name over 50 chars      |
| F3  | Decks          | Create, rename, delete a deck                | Empty title; open another user's deck URL (404)          |
| F4  | Cards          | Add and edit a card                          | Empty front; new deck shows "no cards yet"               |
| F5  | Tags, folders  | Tag a deck, put it in a folder               | Duplicate tag; empty folder state                        |
| F6  | Search         | Search a word, filter by tag                 | `' OR 1=1 --`; "no results" with clear filters          |
| F7  | Review         | Flip with space, rate with 1 to 4            | Turn the network off, rate (rating is kept and retried)  |
| F8  | SM-2           | Rate Again vs Easy and show the next due date| Finish the queue: "Nothing due, come back at ..."        |
| F9  | Progress       | Streak, accuracy chart                       | Brand-new account: empty dashboard                       |
| F10 | AI generation  | Paste notes, edit, accept and reject cards   | Empty notes, over-long notes, quota or provider error    |
| F11 | CSV            | Export, re-import with preview               | File with `=cmd()` cells, wrong header, wrong file type  |
| F12 | Public link    | Open `/s/<slug>` in a private window         | Revoke it, reload: 404                                   |
| F13 | Clone          | Clone as another user                        | Clone twice (duplicate protection); clone while logged out |
| F14 | Moderation     | Report a deck, resolve it as admin           | Log in as a learner and open `/moderation` (refused)     |
| F15 | Goal, reminder | Set the daily goal, watch the ring fill      | Goal 0 or 501 refused                                    |

Rehearse once end to end on the production URL, with the browser console open: it must stay empty.

## 6. Final checklist (roadmap section 8) and its evidence

| Check                                              | Evidence                                                       |
| -------------------------------------------------- | -------------------------------------------------------------- |
| 15 features with bad input and empty state         | Demo script above                                              |
| Passwords hashed; no secrets in repo, bundle, history | `secrets_scan.sh` (tree, history, `--bundle`); Argon2 test   |
| Every route: unauthenticated, wrong-user, non-admin| `test_security_matrix.py`, `test_route_security`               |
| XSS, SQL and CSV injection neutralized             | `test_injection_payloads.py`, CSV tests in `portability`       |
| No horizontal scroll at 375, 768, 1280             | `audit-live.mjs` (reports sideways scroll per page and width)  |
| Spinners, toasts, specific errors on async actions | `src/uxStates.test.tsx`                                        |
| Keyboard run-through; Lighthouse accessibility 90+ | `src/a11y.test.tsx` (axe), your Lighthouse runs                |
| README complete; meaningful commits                | `README.md`, `git log --oneline`                               |
| HTTPS URL, zero console errors on every page       | `smoke.py`, `audit-live.mjs`, manual console check             |
