# Pull-based planner deployment

A push to main runs the existing CI suite. When the repository variable
`ENABLE_PLANNER_DEPLOY` is `true`, a separate job builds a Linux amd64
image, tests proxy sign-in and unauthenticated rejection with disposable
storage, and pushes the tested image to GHCR under its full commit SHA.
The publisher signs the pushed digest using actions/attest and stores the
SLSA build provenance with GitHub. The normal multi-platform release workflow and its tags remain independent.
PRs run tests without publishing production images.

A systemd timer on the server checks the public main ref every three minutes.
The worker uses Buildx to resolve the commit tag to a manifest digest.
Before pulling layers, it verifies the digest with GitHub CLI against the
repository, exact ci.yml identity on refs/heads/main, GitHub Actions OIDC
issuer, source commit, GitHub-hosted runner and SLSA provenance type.
The verified subject must match the production image name and digest.
A missing attestation, verification error or timeout stops that run.
A poll during signing may fail until the next poll. All subsequent operations
use the verified digest. The worker checks the revision label, tries migrations on a network-isolated
SQLite copy and checks main again. It replaces only the planner using the
existing Compose project, data directory and Tailscale gateway. Expect a
brief interruption during recreation. A green publication job proves
publication only. Check the server journal for rollout success.

No incoming webhook, GitHub runner on the server, deploy key or tailnet
credential in CI. Protect main and workflow changes. The trust boundary
includes the GitHub-hosted build, dependencies and anyone able to change
the trusted workflow. Registry write access alone cannot sign a substitute.
The worker is installed separately. Updating the workflow does not upgrade
an older worker. Keep polling disabled until the verifier is installed.

## Branch policy

On this fork main requires an up-to-date PR and both test and docker from
the GitHub Actions app. Admins are included. No second reviewer is required.
Do not require publish-production on PRs because it runs only after merge.

## Before enabling

1. Reconcile main with the actual deployed fork, including the required quick-entry
   migration. The image build checks migration 0014's hash as a minimum floor,
   not proof that all features are present. Confirm a current recovery copy
   of the database and uploads exists before the first rollout.
2. Keep the production GHCR package private. After review and release
   selection, set ENABLE_PLANNER_DEPLOY=true and push via a PR merge to
   main. Check both the push and attestation steps before activation.
3. Confirm the host has Python 3 with SQLite, Git, Docker Engine and Compose
   v2 or newer, Buildx, curl and systemd. The root-owned project at `/srv/apps/trip-planner` must have
   `compose.yaml`, services `gateway` and `planner`, a planner health check,
   a writable `data` mount for UID 1000 and no existing Compose override.
   The worker owns `compose.override.yaml`. Keep that directory root-only.
   Never rerun the original snapshot installer for routine releases.
4. From deploy/production, stage a reviewed copy on the server. Choose a
   fresh directory for each revision. Check the scripts before installing.
   The installer leaves the timer disabled on a new host. It installs the
   checksum-pinned GitHub CLI 2.108.0 amd64 Debian package when needed.
   Review GitHub CLI updates periodically and refresh the pin.

```sh
shasum -a 256 install.sh configure-registry.sh rollout.py planner-deploy.service planner-deploy.timer > SHA256SUMS
ssh belay 'mkdir -m 700 ~/trips-pull'
scp install.sh configure-registry.sh rollout.py planner-deploy.service planner-deploy.timer SHA256SUMS belay:trips-pull/
ssh -t belay 'sudo bash ~/trips-pull/install.sh'
```

5. On Belay, run the interactive credential helper once and again when
   rotating credentials. Use a classic token with read:packages only for
   an account with access to the package and the public repository.
   Prefer a dedicated reader. The token may read other packages that
   account can access. Docker and the verifier use separate root-only
   files under /etc/trips-deploy. Systemd exposes the verifier token as a
   credential. Only the gh process receives GH_TOKEN. Never paste it into
   an issue, PR or chat. Once the approved release is published, run

```sh
sudo bash /usr/local/lib/trip-planner/configure-registry.sh
sudo systemctl start planner-deploy.service
sudo journalctl -u planner-deploy.service -n 30 --no-pager
```

Confirm the journal says Healthy with the intended main SHA. A missing
manifest means CI is still running, failed, or the package is inaccessible.
Check the HTTPS health endpoint from a tailnet device, sign in and verify
trip access. Then run `sudo systemctl enable --now planner-deploy.timer`.
No changes to DNS, firewall, SSH or Tailscale policy are needed.

## Recovery and maintenance

- Stop polling with `sudo systemctl disable --now planner-deploy.timer`.
  Check whether a deployment is already running before doing manual work.
  Disabling the GitHub variable stops new publications only.
- Preflight failures leave the existing app running. Failed switches leave
  `.deploy-paused` in the project directory. When the migration list is
  unchanged and SQLite checks pass, the worker attempts to restore the old
  image. It never automatically overwrites live data. Migration lists cannot
  detect incompatible changes to data semantics.
- If migrations differ or rollback fails, inspect the journal and
  `sudo docker compose logs --tail 100 planner` from the project directory.
  Preserve current data first. Prefer a corrected forward release. The last
  image reference is in `.previous-image`. The last preflight SQLite copy
  is `.before-deploy.db`. This copy excludes uploads and may predate later
  edits. It is replaced on the next preflight and is not a backup strategy.
- After recovery, verify a healthy planner and intact trip, move the pause
  marker aside, test a manual service run and re-enable polling. Review
  disk usage periodically. Retain images needed for rollback.
- Run tests locally with `python3 -B -m unittest discover -s deploy/production`.
