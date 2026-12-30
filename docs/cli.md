# Pocket Travel CLI

Use Python 3.10+ with the standard library. Run `python3 -B tools/trips.py` or the chezmoi launcher `trips`. The launcher reads the machine's TRIPS_PROD_URL setting. Dev is http://127.0.0.1:18028. The deployed instance uses Tailscale identity. Optional environment variables TRIPS_PROD_TOKEN and TRIPS_DEV_TOKEN are scoped to their own instance. Keep credentials out of files and command arguments.

Reads default to dev and trip 1. Use `--prod` for current travel plans. Put global flags before the command. JSON goes to stdout and progress goes to stderr.

```sh
trips overview
trips --prod calendar 2027-06
trips --prod activities list --unplanned
trips --prod activities show 96
trips --prod places list
trips --prod reservations upcoming
trips --prod search "Vancouver Island"
trips --prod --json plans show 87
```

Calendar includes main visits, their stages, stays, transport, overnight overrides and booking markers. Use the full overview for alternative branches. Upcoming deadlines use the server's UTC instants and print the provider's local time.

## Edits

Use explicit --dev or --prod. First use --dry-run, review the proposed JSON and then omit that flag to submit. Dry runs check the input locally using the current overview. Server validation still applies. Check the returned IDs against the planner after saving. See [API fields](api.md).

```sh
trips --dev activities create --file activity.json --dry-run
trips --dev activities update 42 --file changes.json --dry-run
trips --dev plan --file visits.json --dry-run
trips --dev plans update 12 --file dates.json --dry-run
trips --dev reservations create --file watches.json --dry-run
trips --dev reservations update 7 --file change.json --dry-run
trips --dev places cover 3 15 --dry-run
```

Creates accept one object or an array for the same resource. Use the returned activity IDs for visits and watches. Each activity or visit is a separate request. If one fails, inspect the IDs on stderr and check the server before resuming. A reservation batch is one versioned list write. Updating one item preserves the rest. Updates take a partial object. Arrays replace the whole field. Include the current version for plan edits and use --confirm-booked only when authorised. Activities lack server-side version checks. Avoid concurrent activity edits.

An activity can include a JPEG, PNG or WebP file relative to the JSON file, up to 5 MiB. Include credit and licence. Omitting the cover retains it during edits. The places cover command takes place ID and existing credited photo ID. The upload API for places cannot save attribution. Flag this limitation before attempting new place photos.

```json
{"name":"Forest weekend","category":"camping","booking":"required","cover_file":"forest.jpg","credit":"Your name · own photo"}
```

A visit uses inclusive dates and zero-based stage offsets. Use a title alone for a standalone entry, or an activity ID for a linked visit.

```json
[{"activity_id":42,"start_date":"2027-06-14","end_date":"2027-06-15","stages":[{"offset":0,"title":"Walk the shoreline","overnight":"Beach campground"},{"offset":1,"title":"Return home"}]}]
```

A watch defaults to watching with calendar markers enabled.

```json
{"title":"Beach campground","activity_id":42,"timezone":"America/Vancouver","opens":"2027-03-14T07:00","target":"2027-06-14"}
```

## Refresh Canada dev from production

```sh
trips sync --dry-run
trips sync --apply
```

Plain `trips sync` is a dry run. Only run --apply on an explicit refresh request. This replaces dev trip data, including dev-only edits, and briefly stops canada-calendar. Finish editing first and reload open tabs afterwards. No reverse sync or merge is provided.

The command uses GET /api/v1/backup and fetches referenced uploads via API. It validates both SQLite snapshots, requires the same schema and single-user trip, preserves dev identity, settings and caches, rotates the offline cache ID, and boots a private copy with the dev image and networking disabled. Counts compare records, not field-level changes. Production is read-only. Unreferenced uploads are excluded.

Apply requires the existing Docker container, loopback binding and canada-calendar-data volume. It runs ~/dev/canada-trip-trials/backup-dev.sh, reports the verified backup path, stages the replacement, stops dev, swaps the database and files, then checks owner access and plan versions. If restart or verification fails it attempts to restore the previous data and restart dev. If interrupted during the swap, keep the printed /data/.trips-… directory and the verified backup for recovery. Backups contain private data. Do not commit them.

Run `python3 -B tools/test_trips.py` for offline tests. Use only disposable containers to test writes and rollback.
