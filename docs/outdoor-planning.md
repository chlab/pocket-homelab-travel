# Outdoor trip planning

This fork starts from [Pocket Travel at fec5855](https://github.com/abjelosevic88/pocket-homelab-travel/commit/fec5855993aea187cb7b699c604b5cb65b5b6b1d). The baseline commit adds this document only. The [roadmap](https://github.com/chlab/pocket-homelab-travel/issues/1) tracks implementation and acceptance criteria.

## Planning model

- **Places** stay in their own tab. A place can be visited directly or linked to several activities.
- **Activities** get a separate library. A reusable activity describes an experience, its season, duration, sources and relevant outdoor details.
- **Scheduled activities** assign dates to an activity. Repeated outings share the same library entry. Relative stages move with a multi-day outing.
- **Stays and travel** remain independent of activities. Keep a long rental visible while displaying the campsite actually used on an overnight trip.

## Delivery order

1. [Month view](https://github.com/chlab/pocket-homelab-travel/issues/2) and [overnight locations](https://github.com/chlab/pocket-homelab-travel/issues/3). Keep the existing List view available.
2. [Activity data and API](https://github.com/chlab/pocket-homelab-travel/issues/4), [library](https://github.com/chlab/pocket-homelab-travel/issues/5), [stages and repeat visits](https://github.com/chlab/pocket-homelab-travel/issues/6), [calendar scheduling](https://github.com/chlab/pocket-homelab-travel/issues/7) and [import](https://github.com/chlab/pocket-homelab-travel/issues/8).
3. [Permit deadlines](https://github.com/chlab/pocket-homelab-travel/issues/9), [maps](https://github.com/chlab/pocket-homelab-travel/issues/10), [offline reading](https://github.com/chlab/pocket-homelab-travel/issues/11) and [flexible dates and alternatives](https://github.com/chlab/pocket-homelab-travel/issues/12).

## Development

Keep the Go, SQLite and React stack and support single-user operation on localhost. Test migrations against an isolated database. Use synthetic fixtures for a long stay, an overlapping trek and repeated day trips. Keep real itineraries, credentials, booking details and database files outside this public repository.

Use the fork as origin and the original repository as upstream. Compare against the pinned commit above when checking the starting behaviour.
