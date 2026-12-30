# Pull-based deployment

This directory contains an optional deployment workflow for Docker Compose.
Keep hostnames, network addresses, credentials and site-specific operating
instructions outside the repository.

## How it works

1. Pull requests run CI. When publication is enabled, a successful build on
   the default branch publishes a tested container image and signs its digest
   using GitHub artifact attestations.
2. A systemd timer runs the deployment worker. The worker resolves the image
   tag to a digest and verifies the signed provenance against the expected
   repository, workflow, branch and commit before pulling the image by digest.
   If verification fails, the running application stays in place.
3. The worker tests migrations on an isolated SQLite copy, checks the branch
   revision again and updates the application service. It then verifies the
   running version, health and applied migrations.

## Operating the worker

Review the repository and image settings in the workflow and worker before
enabling publication. Keep an independent backup of the database and uploaded
files. The installer and registry helper prompt for the expected short hostname
to guard against running on the wrong machine. Installing the worker and
enabling its timer are separate steps.

Check the service journal to confirm a rollout. GitHub Actions reports image
publication. If a switch fails, the worker pauses further deployments and
attempts an image rollback only when database checks pass and the migration
list is unchanged. Inspect the application logs and preserve current data
before recovery. The worker never restores a database automatically.

Run the deployment tests from the repository root with
`python3 -B -m unittest discover -s deploy/production`.
