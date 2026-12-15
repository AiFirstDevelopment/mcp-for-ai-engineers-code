#!/bin/bash
#
# Commit everything in this repository, unless what is staged holds a secret.
#
#   scripts/commit.sh "<message>"
#
# Stages every change (new files too), then refuses the commit if an added line
# holds a value from .env (8 characters or more: the API key, the Keycloak
# passwords, the requestState key), any Anthropic API key (it starts "sk-" and then "ant-"), a JWT, a Keycloak
# client secret, or an Authorization header that carries a credential. A refused
# commit leaves the changes staged and names the files and the pattern.
set -euo pipefail

MESSAGE="${1:?usage: scripts/commit.sh \"<message>\"}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

git add -A
if git diff --cached --name-only | grep -qx '.env'; then
  echo "commit.sh: .env is staged; not committing" >&2
  exit 1
fi

# Only the lines this commit adds, each prefixed with its file.
ADDED="$(git diff --cached -U0 --no-color --diff-filter=ACMR | awk '
  /^\+\+\+ b\// { file = substr($0, 7); next }
  /^\+/ && !/^\+\+\+/ { print file ": " substr($0, 2) }')"

refuse() {
  echo "commit.sh: $1; not committing" >&2
  printf '%s\n' "$2" | cut -d: -f1 | sort -u | sed 's/^/  /' >&2
  exit 1
}

check() { # check <description> <extended regex> [-i]
  local hits
  hits="$(printf '%s\n' "$ADDED" | grep -E ${3:-} -- "$2" || true)"
  [ -z "$hits" ] || refuse "$1" "$hits"
}

check 'an Anthropic API key' 'sk[-]ant-'
check 'a JWT' 'eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}'
check 'an Authorization header with a credential' 'authorization"?[[:space:]]*[:=][[:space:]]*"?(bearer|basic|dpop)[[:space:]]+[A-Za-z0-9._~+/=-]{8,}' -i
check 'a client secret' '(client_secret|"secret")"?[[:space:]]*[:=][[:space:]]*"?[A-Za-z0-9_-]{16,}' -i

if [ -f .env ]; then
  while IFS= read -r line; do
    value="${line#*=}"
    [ "$line" != "$value" ] && [ "${#value}" -ge 8 ] || continue
    hits="$(printf '%s\n' "$ADDED" | grep -F -- "$value" || true)"
    [ -z "$hits" ] || refuse "a value from .env (${line%%=*})" "$hits"
  done < .env
fi

if git diff --cached --quiet; then
  echo "commit.sh: nothing to commit"
else
  git commit -q -m "$MESSAGE"
  git log --oneline -1
fi
