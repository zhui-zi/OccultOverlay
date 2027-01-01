# Occult Crescent Overlay

This ACT / OverlayPlugin overlay supports South Horn and North Horn. Cloudflare Pages serves the repository root as a static site with no build step. Use vanilla ES5-compatible JavaScript. Each browser script runs in a strict-mode IIFE and shares the `window.OC` namespace.

## Layout and load order

Keep the following script order in `index.html`. Paths are relative to `js/` unless prefixed with `data/`. Bump every `?v=` parameter together, including `css/style.css`, and update the version checks in `tests/main.test.js`.

1. Load game definitions and preferences in order with `data.js`, `settings.js`, `i18n.js` and `history.js`.
2. Load the tracker client, ACT event bridge, Pot logic and SilverDasher client with `api.js`, `overlay.js`, `pots.js` and `silverdasher.js`.
3. Load static map and route data with `data/mapPoints.js` and `data/treasureRoutes.js`.
4. Load `route.js`, `treasure.js`, `radar.js`, `map.js` and `ui.js`. Load `main.js` last to initialize the app and polling loops.

Keep `OC.CES[65]` undefined. Preserve upstream English and Japanese game strings.

## Data boundaries

- OccultTrackerV3 (`infi.ovh`) supports reads and writes. Require strict local ACT evidence for tracker binding and writes. Build uploads only from tracker history (`App._island`) and local ACT observations.
- SilverDasher (`nest.garlandtools.cn`) is read-only and restricted to CN scope. Keep rows at `id: 0` and history in `App._sdIsland`. Never forward SilverDasher data or merged histories to `infi.ovh`.
- Match sources using corroborated events. Preserve the verified `trackingId` throughout a plugin stay because island numbers can change. Manual selection must only attach a tracker row linked to the selected island.

## SilverDasher requests

Use simple cross-origin GET requests with only `{ credentials: 'omit' }`. Do not add custom headers or `cache: 'no-store'`.

- Space automatic snapshots at least 15 seconds apart and manual refreshes at least 10 seconds apart. Never overlap snapshots. Use `?tracking=` when bound and `?overview=1` when unbound or viewing the regional overview.
- Request kill counts only for a visible Battle detail with a valid island number. Allow 20 seconds per island and at least 5 seconds between forced island switches.
- Sync the environment clock on territory entry and every 10 minutes. Pause all requests while hidden. Pause off-island unless the regional overview is open.
- Stop on HTTP 403. Honor `Retry-After` on 429. Otherwise use exponential backoff for 429, 503, other server errors and network failures, starting at 30 seconds and capped at 5 minutes.

## Verification

Run both commands from the repository root.

```sh
node --test tests/*.test.js
git diff --check
```
