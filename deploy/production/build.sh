#!/usr/bin/env bash
set -euo pipefail
# The deployed fork already contains the quick-entry migration.
echo 'dda9cb9d3f8d8c34f911f95ceeff60c36ac52343b63c5527fc8ad8196c94be12  internal/store/migrations/0014_quick_entries.sql' | sha256sum -c -
tag="$IMAGE:$GITHUB_SHA"
docker build --platform linux/amd64 --build-arg VERSION="$GITHUB_SHA" \
  --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.source=https://github.com/chlab/pocket-homelab-travel" \
  -t "$tag" .
# This container has a disposable data volume and no network or host mounts.
id=$(docker run -d --platform linux/amd64 --network none --cap-drop ALL \
  --security-opt no-new-privileges --env HOST=127.0.0.1 --env AUTH_MODE=proxy \
  --env AUTH_PROXY_HEADER=Tailscale-User-Login --env AUTH_PROXY_EMAIL_HEADER=Tailscale-User-Login "$tag")
trap 'docker rm -fv "$id" >/dev/null' EXIT
api=http://127.0.0.1:8080
docker exec "$id" curl --retry 10 --retry-connrefused --retry-delay 1 -fsS "$api/healthz" |
  jq -e --arg rev "$GITHUB_SHA" '.status == "ok" and .version == $rev'
test "$(docker exec "$id" curl -sS -o /dev/null -w '%{http_code}' "$api/api/v1/trips")" = 401
docker exec "$id" curl -fsS -H 'Tailscale-User-Login: test@example.invalid' "$api/api/v1/auth/status" |
  jq -e '.authenticated and .auth_mode == "proxy"'
