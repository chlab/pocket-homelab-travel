# API

All endpoints live under `/api/v1`. Authenticate with the session cookie (the UI) or a token from Settings → API tokens: `Authorization: Bearer pt_…` (or `X-API-Key`). Amounts are integers in minor units (`1250` = 12.50 EUR, `1500` = ¥1500).

## Trips

| Method | Path | |
|---|---|---|
| GET | `/trips?archived=0&q=` | The caller's own trips and the ones shared with them, with counts. Everyone else's trips answer 404, admins included |
| POST | `/trips` | Create: `name`, `destination`, `start_date`, `end_date`, `currency`, `budget`, `firefly_tag` (the Money tag), … |
| GET/PUT/DELETE | `/trips/{id}` | |
| GET | `/trips/{id}/overview` | Everything: trip, places, lodging, transport, expenses, notes, checklists, journal, documents, budget, integrations |
| PUT | `/trips/{id}/members` | `{members:[{user_id, role}]}` (owner only) |
| POST | `/trips/{id}/cover` | multipart `file` |
| POST | `/trips/{id}/duplicate` | `{name, start_date}` |
| POST | `/trips/{id}/refresh` | Drop caches, re-sync the costs from Pocket Money |

## World clocks

`GET /trips/{id}/overview` includes the caller's `world_clocks`. Anyone with access to the trip, including a viewer, can replace their own preferences with `PUT /trips/{id}/world-clocks`.

```json
{"mode":"smart","items":[{"label":"Vancouver","zone":"America/Vancouver"},{"label":"Home","zone":"Europe/Zurich"}]}
```

Choose `smart` to show non-local clocks first, `all` to preserve the saved order or `hidden` to hide the strip. Use up to 12 clocks with IANA time zones and labels of 1–40 characters. An empty list clears the clocks.

## Overnight locations

`GET /trips/{id}/overview` includes an `overnights` map of local dates to sleeping locations. Editors can use `PUT /trips/{id}/overnights/{YYYY-MM-DD}` with `{"location":"Lake camp"}` to override one night. An empty string clears it. Returns the updated map. Lodging reservations remain unchanged.

## Items

`/trips/{id}/places`, `/lodging`, `/transport`, `/expenses`, `/journal`, `/documents` — `GET` list, `POST` create, `PUT /{itemId}` update (only sent fields change), `DELETE /{itemId}`.

- `PUT /trips/{id}/places/reorder` `{day:"2026-08-02", ids:[…]}` moves places onto a day in order (`day:""` = unscheduled).
- Place photos: `GET /trips/{id}/places/{pid}/photos`, `POST …/photos` (multipart `file`), `POST …/photos/find` (Wikipedia/Commons lookup), `POST /trips/{id}/places/photos/find-missing` (background, every place without photos), `GET /trips/{id}/places/photos/{photoID}` (file), `DELETE …/photos/{photoID}`, `POST …/photos/{photoID}/cover`. `POST /trips/{id}/places/{pid}/image` and `/lodging/{lid}/image` still accept a single multipart `file`.
- `/trips/{id}/checklists` `POST {name, kind, template, items[]}`; `POST /checklists/{cid}/items {text}` (multi-line = several items); `PUT /checklists/items/{iid} {done, text}`.
- `POST /trips/{id}/documents` — multipart `file`, `kind`, `name`.

## Trip notes and journal

The trip overview includes `notes` in sidebar order. A note has `id`, `title`, `body` (Markdown) and `revision`. Trip members can read notes. Owners and editors can change them.

| Method | Path | Request and result |
|---|---|---|
| GET | `/trips/{id}/notes` | List notes in sidebar order. |
| POST | `/trips/{id}/notes` | Send `{"title":"Route","body":"## Day one"}`. The title must contain text. The body defaults to an empty string. Returns the new note at revision 1 and places it first. |
| PUT | `/trips/{id}/notes/{noteId}` | Send the current `revision` and at least one of `title` or `body`. For example, `{"revision":1,"title":"New route"}` keeps the body. An empty body string clears it. Returns the updated note with its revision incremented. |
| DELETE | `/trips/{id}/notes/{noteId}?revision=2` | Supply the current revision. Returns 204. |
| PUT | `/trips/{id}/notes/reorder` | Send both complete ID lists, e.g. `{"previous":[9,4],"ids":[4,9]}`. Returns 204. Reordering leaves note revisions unchanged. |

A missing or invalid revision returns 400. A stale revision, a removed note or a changed order returns 409. Fetch the current notes before retrying. Trip JSON, Pocket Move and duplication preserve note order. Copies receive new IDs and start at revision 1.

Journal entries support `markdown: true`. Omitting the flag on creation or import means plain text. Omitting it on update preserves the stored format. The web editor escapes plain text in a draft and saves the converted body and flag together. Exports preserve both formats. Trip duplication leaves journal entries behind.

## Money & integrations

| Method | Path | |
|---|---|---|
| GET | `/trips/{id}/budget` | Summary: planned, actual, remaining, per day, by category, by day |
| POST | `/trips/{id}/money/sync` | Pull the trip owner's tagged withdrawals from Pocket Money now (`/firefly/sync` still works) |
| GET | `/money/tags` | Your own Pocket Money tags, through your connection mode (`/firefly/tags` still works) |

Synced expenses have `source` `money` or `firefly` (direct connection to a real Firefly III); only `category` and `notes` may be changed. The budget's `firefly_count` counts both. `GET /settings` returns `money_mode` (`core` / `direct` / `off`, the mode in effect), `money_via` (`core` / `direct`, or empty when not connected), `money_detail` (why not) and `core_configured`; `PUT /settings` takes `money_mode`, and `firefly_url` / `firefly_token` for Direct (send both empty to disconnect). `POST /integrations/test` with `which: "money"` tests a typed token directly, otherwise the saved mode. Dawarich and Immich report the same way: `dawarich_mode` / `dawarich_via` / `dawarich_detail` and `immich_mode` / `immich_via` / `immich_detail`, plus `dawarich_source` / `immich_source` (`personal` or `box`: whose key Pocket Core hands out); `PUT /settings` takes `dawarich_mode` / `immich_mode`, and the URL + key for Direct. `which: "dawarich"` / `"immich"` test a typed key directly, otherwise the saved mode. Pocket Places (only through Pocket Core) reports `places_mode` (`core` / `off`), `places_via` (`core` or empty) and `places_detail`; `PUT /settings` takes `places_mode`; `which: "places"` asks Core for a fresh link token and reads one place. Pocket Wallet the same: `wallet_mode` / `wallet_via` / `wallet_detail`, `PUT /settings` takes `wallet_mode`, `which: "wallet"` reads the next pass. Pocket Trails the same: `trails_mode` / `trails_via` / `trails_detail`, `PUT /settings` takes `trails_mode`, `which: "trails"` reads Trails' summary.
| GET | `/trips/{id}/dawarich/route` | Simplified polyline `points:[[lat,lng,ts]]`, `distance_km`, `days_km` |
| GET | `/trips/{id}/dawarich/timeline` | Dawarich's day summaries with journeys and visits |
| GET | `/trips/{id}/photos` | Immich assets in the date range |
| GET | `/trips/{id}/photos/{assetId}/thumb?size=thumbnail\|preview` | Proxied thumbnail |
| GET | `/trips/{id}/weather` | Daily weather for the trip dates |
| GET | `/trips/{id}/pocket-places` | The viewer's own Pocket Places for the trip (through Pocket Core, `places:read`): `{status, reason, detail, places_url, trip_url, lists, want, been, visits, spent}`. Always 200; `status` is `ok`, `no_core`, `off` (switched off in Settings), `unavailable` (Core refused the link, `reason` says which) or `error` (no answer within 6 s). Open a place at `places_url + /places/{id}`, a list at `/lists/{id}` |
| GET | `/trips/{id}/pocket-wallet` | The viewer's own tickets and boarding passes for the trip from Pocket Wallet (through Pocket Core, `wallet:read`): `{status, reason, detail, wallet_url, passes}`. `passes` are the ones filed with the trip plus the ones starting between its dates not filed with another trip, each once, by `starts_at` (local time where it happens); each has `id, kind (ticket\|boarding), name, issuer, starts_at, ends_at, venue, destination, seat, gate, ref, holder, has_code, trip_id, archived`. Same statuses as Pocket Places. Open a pass full screen at `wallet_url + /cards/{id}?show=1` |
| GET | `/trips/{id}/pocket-trails` | The viewer's own outings for the trip from Pocket Trails (through Pocket Core, `trails:read`): `{status, reason, detail, trails_url, outings}`. `outings` are the ones filed with the trip in Trails (`trip_ref` = the trip id) plus the ones dated between its dates not filed with another trip, each once, by date and start time; each has `id, title, activity, date, start_time, back_by, status (planned\|out\|done\|cancelled), route_name, distance_m, gain_m, minutes, trip_ref, trip_name`. Same statuses as Pocket Places. Open an outing at `trails_url + /outings/{id}` |
| GET | `/fx?from=USD&to=EUR&date=` | Exchange rate |
| GET | `/currencies` | ISO 4217 list |
| POST | `/integrations/test` | `{which, url, key}`; a masked key means the caller's own stored one |

Add `?refresh=1` to the Dawarich / Immich / weather endpoints to bypass the cache.

## AI (needs an OpenAI key)

| Method | Path | |
|---|---|---|
| POST | `/trips/{id}/ai/suggest` | `{interests, near, category, count}` → `{suggestions:[{name, category, why, area, lat, lng, address, website, geocoded, duration_min, best_time, exists}]}` |
| POST | `/trips/{id}/ai/plan` | `{pace: relaxed\|\|packed, notes, reschedule}` → `{items:[{place_id, name, day_date, start_time, duration_min, note}], summary, unplaced}`; `{apply:true, items}` writes it |
| POST | `/trips/{id}/ai/describe` | `{place_id}` or `{name, address, category}` → `{description, tips, duration_min, best_time}` |
| POST | `/trips/{id}/ai/packing` | `{notes, name, create}` → groups of items; `create:true` makes the checklist |
| POST | `/trips/{id}/ai/recap` | `{style: story\|summary\|social, save}` → `{text}` |

## Outside world

`GET /geo/search?q=` (Nominatim), `GET /geo/reverse?lat&lng`, `GET /geo/discover?lat&lng&radius=3000&category=food` (Overpass), `GET /geo/wiki?q=` (Wikipedia summary), `GET /geo/weather?lat&lng&start&end` (Open-Meteo).

## Exports & imports

- `GET /trips/{id}/export/calendar.ics`, `/export/trip.gpx?route=1`, `/export/trip.json`
- `GET /cal/{id}.ics?token=pt_…` — calendar subscription URL for phones
- `POST /import/adventurelog/collections {url, username, password}` → list; `POST /import/adventurelog {…, collections:[ids], images:true}`
- `POST /import/trip` — a JSON export
- `GET /export.json` — every trip you made in one file; `POST /import` takes it (or one trip's file) back and skips trips you already have (same name and dates). Pocket Move can copy your trips out and bring them in (`GET /pocket/portable`, links `move:export` / `move:import`).

## Pocket Search, Day and Hub

Three read-only routes in the shape every Pocket app answers in (Pocket Core's `docs/capabilities.md`). A signed-in person or a token can call them; another Pocket app needs the link named below, which opens that one route only. All three run as the person asking and cover their own trips and the ones shared with them.

| Method | Path | Link | |
|---|---|---|---|
| GET | `/pocket/search?q=&limit=8` | `pocket:search` | `{items: [{id, title, snippet, kind, date, url}]}`. `kind` is `trip`, `booking` (a stay or a leg) or `stop` (a place); `id` is `trip:1`, `stay:3`, `transport:5`, `place:9`. Trips match on name, destination and description; stays, legs and places on their own names, addresses, carrier, flight number and booking numbers, where some words may be the trip's name or destination. Every word must be found; a query without a letter or digit finds nothing. Order: trips found by name or destination (the one you are on, the ones ahead soonest first, without dates, past ones newest first, archived and cancelled last), then what is inside trips in the same order, then trips found only by their description. `url` opens the trip, or its *Stay & transport*, *Itinerary* or *Places* tab |
| GET | `/pocket/day/{YYYY-MM-DD}` | `pocket:day` | `{date, summary, items: [{id, time, end, title, sub, kind, done, url, note}]}` for each trip that runs that day (not archived, not cancelled): one `trip day` row ("Day 2 of 5 in Lisbon", with where you sleep), then the itinerary's rows in its order: legs leaving or landing that day (`kind` = `flight`, `train`, `bus`, `car`, `ferry`, `taxi`, `bike`, `walk`, `travel`), check-in and check-out (`stay`) and the places with that day (`plan`; `done` when visited; skipped ones are left out). `time` is the local clock where it happens, absent when none was entered (a stay has dates only). No trip that day: no summary and no items. `?tz=` is accepted and not used |
| GET | `/pocket/widget` | `pocket:widget` | `{line, items: [{id, title, detail, url}], url}`: the trip you are on (`line` = "Day 2 of 5 in Lisbon") or else the next one ("Lisbon in 12 days", "Lisbon tomorrow") with the next five itinerary rows from today on, without the places already visited (`detail` = "Today · 15:00", "Tomorrow", "Sat 14 Aug · 07:30"). No trip now or ahead: empty |

`GET /pocket/records` (link `pocket:records`, for Pocket Insights): the person's own trips (like the export; shared trips stay with their owners) and their places, stays, legs and costs, cut down to listed fields only: names, destination with its city and country, dates, status, coordinates, categories, carriers, prices and amounts in minor units with their currency, a trip's budget, spent and planned in its currency, and the Pocket Money transaction behind a synced cost. Never descriptions, notes, the journal, lists, documents, photos, addresses, phone numbers, links, booking or reservation numbers, seats or flight numbers. The allowlist is in `meta.fields`; that link opens nothing else, and `move:export` does not open this route.

## Misc

`GET /home` (home page data), `GET /dashboard` (flat numbers for a Homepage widget: `trips`, `upcoming`, `days_traveled`, `places`, `next_trip_text`), `GET /meta` (category lists), `/users`, `/settings` (the caller's own preferences and integrations; title and `fx_auto` are box-wide, admin only), `/settings/system` (admin), `/tokens`, `GET /backup` (SQLite download, admin), `/healthz`, `/readyz`, `/metrics`.

## Activity library

Under `/api/v1/trips/{tripID}`, readers can list activities and view covers. Writers can create, replace and delete activities. The same routes work in no-login mode. Existing `/activity` history and place visits are independent.

| Method | Path | Result |
|---|---|---|
| GET | `/activities` | Array, also included as `activities` in `/overview` |
| POST | `/activities` | 201 and the created activity |
| PUT | `/activities/{id}` | 200 and the replacement activity |
| DELETE | `/activities/{id}` | 204, leaving places intact |
| GET | `/activities/{id}/cover` | Image bytes or 404 |

Example POST body for a single day at a crag

```json
{
  "name": "Practice laps", "category": "climbing", "region": "Example Valley",
  "description": "A short day at the wall", "min_days": 0.5, "max_days": 1,
  "difficulty": "moderate", "best_months": [5,6,7], "favourite": true,
  "booking": "none", "links": ["https://example.org/topo"], "last_verified": "2026-05-01",
  "notes": "Check access\n\nFrench grade: 5c\nPitches: 3\nProtection: Sport", "place_ids": [14,15]
}
```

Use existing IDs from the trip or omit `place_ids`. Deleting a place removes only its links. For example, to unlink all places while keeping the other fields, send the returned object back with `place_ids` set to `[]`.

```sh
base=http://localhost:8080/api/v1/trips/1/activities
curl -fsS "$base" | jq 'map(select(.id == 3))[0] | .place_ids = []' |
  curl -fsS -X PUT -H 'Content-Type: application/json' --data-binary @- "$base/3"
```

Optional `icon` applies to every scheduled visit. Omit it or send an empty string to follow the category, send `none` to hide the icon, or choose a symbol such as `boot`, `climber` or `car`. See `activityIcons` in `internal/server/activities.go` for supported names. Include the current override when replacing an activity.

Only name and category are required. The overview lists valid categories in `activity_categories`. Put route details, gear and other activity-specific information in searchable free-form `notes`. Supported categories are hiking, climbing, canoeing, kayaking, cycling, camping, swimming, excursions, culture, events, food, task and other.

Durations use days, including fractions. A missing maximum defaults to the minimum. Zero for both means unspecified. Months are unique integers from 1 to 12. Difficulty accepts easy, moderate, hard or expert. Booking accepts none, recommended or required. Empty strings mean unknown. Links use HTTP(S) and dates use YYYY-MM-DD.

For a local cover, include `cover` as a base64 string (JPEG, PNG or WebP, up to 5 MiB decoded) and `credit` for attribution and licence. Omit `cover` on PUT to retain the image, or send an empty string to remove it. Read responses include `cover_version` instead of the bytes. Zero means no cover.

## Converted itinerary entries

The trip overview returns geographic visits in `places` and converted non-geographic rows in `activity_entries`. Combine the two for calendar views. Both use the same entry IDs, fields, photo ownership and existing day, status and reordering endpoints. The `entry_activities` object maps entry IDs to library IDs. A location may have an associated activity while remaining in Places.

Activities expose read-only `related_ids` for former links to other converted activities. Editing library details leaves dated stage descriptions intact. Deleting an activity releases its entries as standalone visits, preserving their dates and photos.

## Scheduled activities

GET /trips/{tripID}/plans returns the overview's plans array. POST to that collection to create a visit. PUT a full plan including its current version to /trips/{tripID}/plans/{id}, or DELETE there with ?version=N. Mutations return the refreshed list. Changing an already booked visit requires explicit confirmation via confirm=true. Stale versions return 409.

```json
{"activity_id":1,"status":"tentative","start_date":"2021-05-31","end_date":"2021-06-01","start_time":"09:00","notes":"Meet at the trailhead","stages":[{"offset":0,"title":"Approach","description":"Walk in","overnight":"Lake","place_ids":[2],"routes":[3]}]}
```

Dates are inclusive trip-local days. Times use HH:MM. States are tentative, scheduled, booked, completed and cancelled. Stages are ordered by unique zero-based day offsets. Routes reference related activities in this trip. Sources are read-only links to converted itinerary rows.

## Reservations

PUT /trips/{tripID}/reservations accepts the complete overview reservations object with version and items. Use the returned list for the next edit. A stale version returns 409. Dependencies are reservation IDs in the same list. Source timestamps use YYYY-MM-DDTHH:MM in the named IANA zone. The server derives UTC instants and rejects ambiguous or missing times. Markers use the booking provider's calendar day. Confirmation references are visible to trip members.

## Flexible dates and alternative itineraries

An activity can have window_start, window_end and window_days, or omit all three. A preference does not schedule a visit. POST a name, start_date, end_date and notes to /trips/{tripID}/branches. PUT the full record and revision to /branches/{id} within the same trip. DELETE with ?revision=N only works on empty alternatives. Each write returns all alternatives.

Set branch_id on plans to the selected alternative or 0 for the main itinerary. Visits must fit inside their branch. The overview includes every option. Calendar selection is local to the viewing tab. A whole main visit that overlaps the alternative is suppressed for comparison. Held lodging and reservation records are shared. Selecting another option never cancels a booking.

## Shared drink trackers

Trip members can read `GET /trips/{id}/drinks`. It returns an array of trackers with id, name and drinks (newest dates first). Only trip editors and owners can write.

- `POST /trips/{id}/drink-trackers` accepts `{"name":"Sam"}` and returns the tracker ID.
- `POST /trips/{id}/drinks` accepts `{"tracker_id":1,"date":"2027-06-14","label":"Beer","ml":330,"abv":5}`. Use the local calendar date and ABV in percent.
- `PUT /trips/{id}/drinks/{drinkId}` replaces a serving using the same fields and tracker. Both writes return the serving with its ID and calculated grams of alcohol.
- `DELETE /trips/{id}/drinks/{drinkId}` removes a serving.

The online Drinks tab uses 13.45 g per Canadian standard drink. Rolling totals include today on the device. The weekly average is the previous 28 days including today divided by four. Logs are separate from the offline overview, journal and public trip pages.
