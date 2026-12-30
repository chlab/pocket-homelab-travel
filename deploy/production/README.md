# Pull-based planner deployment

A push to main runs the existing CI suite. When the repository variable
`ENABLE_PLANNER_DEPLOY` is `true`, a separate job builds a Linux amd64
image, tests proxy sign-in and unauthenticated rejection with disposable
storage, and pushes the tested image to GHCR under its full commit SHA.
The normal multi-platform release workflow and its tags remain independent.
PRs run tests without publishing production images.

A systemd timer on the server checks the public main ref every three minutes.
Only a published image for that exact commit qualifies. The worker checks
the revision label, pins the digest, tries migrations on a network-isolated
SQLite copy and checks main again. It replaces only the planner using the
existing Compose project, data directory and Tailscale gateway. Expect a
brief interruption during recreation. A green publication job proves
publication only. Check the server journal for rollout success.

No incoming webhook, GitHub runner on the server, deploy key or tailnet
credential in CI. People able to push to main or publish to the production
package are trusted to deploy application code with access to trip data.
Restrict both and protect workflow changes. Image labels check consistency,
not provenance. The installed worker is reviewed and updated separately.

## Before enabling

1. Reconcile main with the actual deployed fork, including the required quick-entry
   migration. The image build checks migration 0014's hash as a minimum floor,
   not proof that all features are present. Confirm a current recovery copy
   of the database and uploads exists before the first rollout.
2. Review the changes, merge them and set the repository Actions variable
   `ENABLE_PLANNER_DEPLOY=true`. Push to main to produce the first image.
   Check the publish job. The package may initially be private. For anonymous
   pulls, review image contents and explicitly choose public visibility for
   `ghcr.io/chlab/pocket-homelab-travel-production`. Public visibility cannot
   be undone. Alternatively keep the package private and log in to GHCR as
   root on the server with a read-only package credential. Never store that
   token in the repository. No token is required for public images.
3. Confirm the host has Python 3 with SQLite, Git, Docker Engine and Compose
   v2 or newer. The root-owned project at `/srv/apps/trip-planner` must have
   `compose.yaml`, services `gateway` and `planner`, a planner health check,
   a writable `data` mount for UID 1000 and no existing Compose override.
   The worker owns `compose.override.yaml`. Keep that directory root-only.
   Never rerun the original snapshot installer for routine releases.
4. From deploy/production, stage a reviewed copy on the server. Choose a
   fresh directory for each revision. Check the scripts before installing.
   The installer leaves the timer disabled on a new host.

```sh
sha256sum install.sh rollout.py planner-deploy.service planner-deploy.timer > SHA256SUMS
ssh belay 'mkdir -m 700 ~/trips-pull'
scp install.sh rollout.py planner-deploy.service planner-deploy.timer SHA256SUMS belay:trips-pull/
ssh -t belay 'sudo bash ~/trips-pull/install.sh'
```

5. Keep the GHCR package private by default. After publication, authenticate
   on Belay with `sudo docker login ghcr.io -u YOUR_GITHUB_USER`. Use a classic
   token with only read:packages at the password prompt. The token can read
   other packages accessible to that account. Use a dedicated reader if needed.
   Root's Docker config must remain private. Never paste credentials in a PR.
   After the first release has been reviewed and published, run on Belay:

```sh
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
