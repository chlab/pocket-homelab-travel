#!/bin/bash
# Run interactively as root on the deployment host. No token in argv or shell history.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
read -rp 'Expected deployment hostname (short name): ' expected_host
[[ -n $expected_host && $(hostname -s) == "$expected_host" ]] || {
    echo 'Deployment hostname mismatch.' >&2
    exit 1
}
export DOCKER_CONFIG=/etc/trips-deploy/docker
install -d -m 0700 /etc/trips-deploy "$DOCKER_CONFIG"
read -rp 'GitHub username: ' username
read -rsp 'GitHub classic token with read:packages only: ' token
echo
[[ -n $token && -n $username ]]
printf '%s\n' "$token" | docker login ghcr.io -u "$username" --password-stdin
printf '%s\n' "$token" > /etc/trips-deploy/github-token.new
mv /etc/trips-deploy/github-token.new /etc/trips-deploy/github-token
unset token
