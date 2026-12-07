#!/usr/bin/env bash
# Look for secrets in the working tree, the whole git history and (if built) the frontend bundle.
#
#   scripts/secrets_scan.sh            # tree + history
#   scripts/secrets_scan.sh --bundle   # also scan the built bundle (frontend/dist, or $BUNDLE_DIR) (run `npm run build` first)
#
# Exits 1 if anything that looks like a real secret turns up. It is a safety net, not a
# replacement for keeping secrets in the host's environment variables.
set -u
cd "$(git rev-parse --show-toplevel)"

PATTERN='sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|postgres(ql)?://[^:@/ ]+:[^@ ]{6,}@[A-Za-z0-9.-]+\.[a-z]{2,}|(SECRET_KEY|API_KEY|ACCESS_KEY|PASSWORD|TOKEN|SECRET)[A-Z_]*[ ]*[:=][ ]*["'"'"'][A-Za-z0-9+/_=-]{20,}["'"'"']'
# Values that are meant to be public or fake: placeholders, test fixtures and the dev-only key.
ALLOWED='example|your-|changeme|choose-a|ci-only|insecure-dev|correct-horse|brand-new|placeholder|xxxx|<'

found=0
report() { # label, matches
  if [ -n "$2" ]; then
    echo "!! $1"; echo "$2" | head -20; found=1
  else
    echo "ok $1"
  fi
}

ignored_tracked=$(git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v '\.example$')
report "no real .env file is tracked" "$ignored_tracked"

ever=$(git log --all --name-only --format= | sort -u | grep -E '(^|/)\.env($|\.)|\.pem$|id_rsa|\.sqlite3?$' | grep -v '\.example$')
report "no .env, key or database file was ever committed" "$ever"

tree=$(git grep -nIE "$PATTERN" -- . ':!*.lock' ':!*package-lock.json' ':!scripts/secrets_scan.sh' | grep -viE "$ALLOWED")
report "working tree has no secret-looking values" "$tree"

history=$(git log --all -p --no-color -U0 | grep -E '^\+' | grep -vE '^\+\+\+' | grep -E "$PATTERN" | grep -viE "$ALLOWED")
report "git history has no secret-looking values" "$history"

if [ "${1:-}" = "--bundle" ]; then
  if [ ! -d "${BUNDLE_DIR:-frontend/dist}" ]; then echo "!! bundle directory not found: run npm run build first"; exit 2; fi
  bundle=$(grep -rEoI "$PATTERN" "${BUNDLE_DIR:-frontend/dist}" | grep -viE "$ALLOWED")
  report "built bundle has no secret-looking values" "$bundle"
  names=$(grep -rEoI 'AI_API_KEY|DJANGO_SECRET_KEY|PROXY_SHARED_SECRET|EMAIL_HOST_PASSWORD|DATABASE_URL' "${BUNDLE_DIR:-frontend/dist}" | sort -u)
  report "built bundle never mentions a server secret by name" "$names"
fi

exit $found
