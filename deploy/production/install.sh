#!/bin/bash
# Install the pull worker only. Activation is separate.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
[[ $EUID == 0 && $(hostname -s) == belay ]]
cd "$(dirname "$(realpath "$0")")"
sha256sum -c SHA256SUMS
test -s /srv/apps/trip-planner/data/pocket-travel.db
test -f /srv/apps/trip-planner/compose.yaml
command -v git docker python3 >/dev/null
docker compose version
python3 -I -c 'import sqlite3'
systemd-analyze verify "$PWD/planner-deploy.service" "$PWD/planner-deploy.timer"
install -D -m 0700 rollout.py /usr/local/lib/trip-planner/rollout.py
install -m 0644 planner-deploy.service planner-deploy.timer /etc/systemd/system/
systemctl daemon-reload
echo 'Worker installed. Timer activation unchanged.'
