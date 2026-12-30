#!/bin/bash
# Install the pull worker only. Activation is separate.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
read -rp 'Expected deployment hostname (short name): ' expected_host
[[ -n $expected_host && $(hostname -s) == "$expected_host" ]] || {
    echo 'Deployment hostname mismatch.' >&2
    exit 1
}
cd "$(dirname "$(realpath "$0")")"
sha256sum -c SHA256SUMS
test -s /srv/apps/trip-planner/data/pocket-travel.db
test -f /srv/apps/trip-planner/compose.yaml
command -v git docker python3 >/dev/null
docker compose version
docker buildx version
if ! /usr/bin/gh attestation verify --help 2>/dev/null | grep -- '--source-digest' >/dev/null; then
    test "$(dpkg --print-architecture)" = amd64
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl --proto '=https' --proto-redir '=https' -fsSL --max-time 180 \
        https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_linux_amd64.deb -o "$tmp/gh.deb"
    echo "76a64c047e63e296c7dc193ec56918dd852b6da8f1dbeeab5e60eb1faed01b7f  $tmp/gh.deb" | sha256sum -c -
    dpkg -i "$tmp/gh.deb"
fi
help=$(/usr/bin/gh attestation verify --help)
for flag in source-ref source-digest cert-identity cert-oidc-issuer deny-self-hosted-runners predicate-type; do
    [[ $help == *"--$flag"* ]] || exit 1
done
python3 -I -c 'import sqlite3'
systemd-analyze verify "$PWD/planner-deploy.service" "$PWD/planner-deploy.timer"
install -D -m 0700 configure-registry.sh /usr/local/lib/trip-planner/configure-registry.sh
install -D -m 0700 rollout.py /usr/local/lib/trip-planner/rollout.py
install -m 0644 planner-deploy.service planner-deploy.timer /etc/systemd/system/
systemctl daemon-reload
echo 'Worker installed. Timer activation unchanged.'
