#!/usr/bin/python3
"""Run only from the root-owned Compose directory on the deployment host."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile

REPO = "chlab/pocket-homelab-travel"
IMAGE = "ghcr.io/" + REPO + "-production"
DB = Path("data/pocket-travel.db")
OVERRIDE = Path("compose.override.yaml")
PREVIOUS = Path(".previous-image")
PAUSE = Path(".deploy-paused")


def run(*args, timeout=120):
    return subprocess.check_output(args, text=True, timeout=timeout).strip()


def head():
    ref = run("git", "ls-remote", "--exit-code", f"https://github.com/{REPO}.git",
              "refs/heads/main", timeout=30).split()[0]
    if not re.fullmatch("[a-f0-9]{40}", ref):
        raise ValueError("Unexpected main revision")
    return ref


def atomic(path, text):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text)
    tmp.replace(path)


def migrations(db):
    with contextlib.closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
        if conn.execute("PRAGMA quick_check").fetchone() != ("ok",):
            raise RuntimeError("SQLite integrity check failed")
        return [r[0] for r in conn.execute("SELECT name FROM schema_migrations ORDER BY name")]


def snapshot():
    tmp = Path(".before-deploy.tmp")
    with contextlib.closing(sqlite3.connect(DB.resolve().as_uri() + "?mode=ro", uri=True)) as src:
        with contextlib.closing(sqlite3.connect(tmp)) as dest:
            src.backup(dest)
            dest.execute("PRAGMA journal_mode=DELETE")
    if migrations(tmp) != migrations(DB):
        raise RuntimeError("Schema changed during snapshot")
    tmp.replace(".before-deploy.db")


def inspect(kind, name):
    return json.loads(run("docker", kind, "inspect", name))[0]


def current():
    cid = run("docker", "compose", "ps", "-q", "planner")
    info = inspect("container", cid)
    if info["State"]["Health"]["Status"] != "healthy":
        raise RuntimeError("Current planner unhealthy. Inspect before deploying.")
    return info


def verify_provenance(sha, digest):
    # Only gh receives this token. Docker reads its own restricted config.
    token = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "github-token").read_text().strip()
    if not token:
        raise RuntimeError("Missing verifier credential")
    identity = f"https://github.com/{REPO}/.github/workflows/ci.yml@refs/heads/main"
    result = subprocess.check_output([
        "/usr/bin/gh", "attestation", "verify", f"oci://{IMAGE}@{digest}",
        "--repo", REPO, "--cert-identity", identity,
        "--cert-oidc-issuer", "https://token.actions.githubusercontent.com",
        "--source-ref", "refs/heads/main", "--source-digest", sha,
        "--deny-self-hosted-runners", "--predicate-type", "https://slsa.dev/provenance/v1",
        "--format", "json",
    ], env={**os.environ, "GH_TOKEN": token, "GH_PROMPT_DISABLED": "1"},
       text=True, timeout=120)
    for entry in json.loads(result):
        subjects = entry["verificationResult"]["statement"]["subject"]
        if any(s["name"] == IMAGE and "sha256:" + s["digest"]["sha256"] == digest
               for s in subjects):
            return
    raise RuntimeError("No verified attestation for the expected image and digest")


def candidate(sha):
    # Resolve only metadata by tag. Verification and all subsequent operations
    # use the same immutable digest, even if the tag is moved concurrently.
    query = subprocess.run(["docker", "buildx", "imagetools", "inspect", "--format",
                            "{{json .Manifest}}", f"{IMAGE}:{sha}"],
                           capture_output=True, text=True, timeout=60)
    if query.returncode:
        if "manifest unknown" in query.stderr.lower() or "not found" in query.stderr.lower():
            print(f"No published image for {sha} yet. Check CI if this persists.")
            return None
        raise RuntimeError(query.stderr)
    digest = json.loads(query.stdout)["digest"]
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise RuntimeError("Invalid registry digest")
    verify_provenance(sha, digest)
    image = f"{IMAGE}@{digest}"
    run("docker", "pull", "--platform", "linux/amd64", image, timeout=300)
    info = inspect("image", image)
    if (info["Architecture"] != "amd64" or image not in info["RepoDigests"] or
            info["Config"]["Labels"].get("org.opencontainers.image.revision") != sha):
        raise RuntimeError("Unexpected image digest, architecture or commit")
    return image


def preflight(image, sha):
    # Migrate a private copy with no credentials, network, uploads or live mounts.
    import shutil
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as temp:
        folder = Path(temp)
        db = folder / DB.name
        shutil.copyfile(".before-deploy.db", db)
        os.chown(folder, 1000, 1000)
        os.chown(db, 1000, 1000)
        cid = run("docker", "run", "-d", "--pull=never", "--network=none",
                  "--user=1000:1000", "--cap-drop=ALL", "--security-opt=no-new-privileges",
                  "-e", "AUTH_MODE=proxy", "-e", "HOST=127.0.0.1",
                  "-v", f"{folder}:/data", image)
        try:
            health = json.loads(run("docker", "exec", cid, "curl", "--retry", "15",
                                    "--retry-connrefused", "--retry-delay", "1", "-fsS",
                                    "http://127.0.0.1:8080/healthz", timeout=35))
            if health.get("version") != sha or health.get("status") != "ok":
                raise RuntimeError("Candidate failed health or version check")
            run("docker", "stop", cid)
            return migrations(db)
        finally:
            run("docker", "rm", "-fv", cid)


def switch(image):
    doc = {"services": {"planner": {"image": image}}}
    atomic(OVERRIDE, json.dumps(doc) + "\n")
    run("docker", "compose", "up", "-d", "--no-deps", "--pull", "never",
        "--wait", "--wait-timeout", "75", "planner", timeout=150)
    if current()["Image"] != inspect("image", image)["Id"]:
        raise RuntimeError("Unexpected running image")


def deploy():
    if PAUSE.exists():
        raise RuntimeError("Paused: " + PAUSE.read_text())
    if OVERRIDE.exists() and not PREVIOUS.exists():
        raise RuntimeError("Existing unmanaged Compose override")
    old = current()
    sha = head()
    if (old["Config"].get("Labels") or {}).get("org.opencontainers.image.revision") == sha:
        return
    image = candidate(sha)
    if image is None:
        return
    snapshot()
    before = migrations(DB)
    after = preflight(image, sha)
    if not set(before).issubset(after):
        raise RuntimeError("Preflight removed existing migrations")
    if head() != sha:
        print("main changed during preflight. Skipping stale build.")
        return
    previous = old["Config"]["Image"]
    if inspect("image", previous)["Id"] != old["Image"]:
        raise RuntimeError("Previous image reference has moved")
    atomic(PREVIOUS, previous + "\n")
    atomic(PAUSE, f"Unverified deployment of {sha}. Check logs before resuming.\n")
    try:
        switch(image)
        health = json.loads(run("docker", "compose", "exec", "-T", "planner", "curl",
                                "-fsS", "http://127.0.0.1:8080/healthz", timeout=15))
        if health.get("status") != "ok" or health.get("version") != sha:
            raise RuntimeError("Running version failed verification")
        if migrations(DB) != after:
            raise RuntimeError("Deployed database differs from preflight schema")
    except Exception:
        # Never replace live trip data or downgrade a migrated database.
        if before == after and migrations(DB) == before:
            print("Rolling back the planner image", file=sys.stderr)
            switch(previous)
        raise
    PAUSE.unlink()
    print(f"Healthy: {sha} ({image})")


if __name__ == "__main__":
    os.umask(0o077)
    with open(".deploy.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deploy()
