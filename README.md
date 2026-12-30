# MapSocket JavaScript SDK

The official JavaScript and TypeScript SDK for [MapSocket](https://mapsocket.com): geofencing, trips, location
context, place search, elevation, hosted datasets and tilesets, and georeferenced maps. Works in Node 20+, Bun, Deno, edge runtimes and browsers. ESM and CommonJS,
zero runtime dependencies.

- API reference: https://mapsocket.com/docs/api/
- Three entry points:
  - `@mapsocket/sdk`: the API client for servers (`MapSocket`).
  - `@mapsocket/sdk/webhooks`: `verifyWebhook()` for incoming webhooks.
  - `@mapsocket/sdk/browser`: a location tracker for web pages (publishable key only).

## Install

```sh
npm install @mapsocket/sdk
```

## Keys

| Key | Where | Can call |
|---|---|---|
| `pk_live_…` publishable | apps, browsers | `track`, `context`, `searchPlaces`, `elevation` and `elevation.profile`, geofence search and checks, trip create/update (single destination) |
| `sk_live_…` secret | servers only | everything |

Never ship a secret key in a browser or an app. The browser entry refuses one, and so does `new MapSocket()` when it
detects a browser page.

## Server quick start

```ts
import { MapSocket, MapSocketError } from '@mapsocket/sdk';

const mapsocket = new MapSocket({ secretKey: process.env.MAPSOCKET_SECRET_KEY! }); // sk_live_example

// Create (or replace) a 150 m circle. Coordinates are [longitude, latitude].
await mapsocket.geofences.upsert('stores', 'lisbon-chiado', {
  type: 'circle',
  center: { type: 'Point', coordinates: [-9.1427, 38.7104] },
  radius: 150,
  description: 'Chiado store',
});

// Report a location. The response lists the events it fired.
const { events } = await mapsocket.track({ userId: 'courier-7', latitude: 38.7105, longitude: -9.1425, accuracy: 12 });
for (const e of events) console.log(e.type, e.geofence?.externalId);

// Location context, places and elevation.
const ctx = await mapsocket.context({ latitude: 38.7105, longitude: -9.1425 });
const cafes = await mapsocket.searchPlaces({ near: { latitude: 38.7105, longitude: -9.1425 }, categories: ['cafe'] });
const { elevations } = await mapsocket.elevation([{ latitude: 38.7105, longitude: -9.1425 }], { units: 'm' });
const { length, ascent } = await mapsocket.elevation.profile({
  line: { type: 'LineString', coordinates: [[-9.1427, 38.7104], [-9.1336, 38.7139]] },
  samples: 50,
});

// Trips.
const { trip } = await mapsocket.trips.create({
  externalId: 'order-1001',
  userId: 'courier-7',
  destinationGeofenceTag: 'stores',
  destinationGeofenceExternalId: 'lisbon-chiado',
});
await mapsocket.trips.update(trip.id, { status: 'completed' });

// Errors.
try {
  await mapsocket.users.get('nobody');
} catch (e) {
  if (e instanceof MapSocketError) console.log(e.status, e.code, e.message); // 404 not_found …
}
```

### Options

```ts
new MapSocket({
  secretKey: 'sk_live_example', // or publishableKey: 'pk_live_example'
  baseUrl: 'https://api.mapsocket.com', // default
  timeoutMs: 10_000, // per attempt, default 10 s
  maxRetries: 3, // default 3; 0 turns retries off
  fetch: customFetch, // default: global fetch
});
```

### Methods

List methods return arrays and single-resource methods return the object (the API's `{ geofence }`-style envelope is
unwrapped). `delete` methods resolve to `undefined`.

| Call | API |
|---|---|
| `track(input)` | `POST /v1/track` |
| `context({ latitude, longitude })` | `GET /v1/context` |
| `searchPlaces({ near, radius?, chains?, categories?, limit? })` | `GET /v1/search/places` |
| `elevation(points, { units? })` | `GET /v1/elevation` (1–100 points) |
| `elevation.profile({ line \| polyline, precision?, samples? \| spacing?, units? })` | `POST /v1/elevation/profile` |
| `geofences.list(params?)` / `create(input)` / `get(tag, externalId)` / `upsert(tag, externalId, input)` / `delete(tag, externalId)` | `/v1/geofences…` |
| `geofences.import({ featureCollection, … } \| { csv })` | `POST /v1/geofences/import` |
| `geofences.search({ near, radius?, tags?, limit? })` | `GET /v1/search/geofences` |
| `geofences.check({ points, tag? })` | `POST /v1/geofences/check` |
| `geofences.checkOne(tag, externalId, { latitude, longitude })` | `GET /v1/geofences/{tag}/{externalId}/check` |
| `geofences.listUsers(tag, externalId, { limit? })` | `GET /v1/geofences/{tag}/{externalId}/users` |
| `geofences.refresh(tag, externalId)` (isochrones) | `POST /v1/geofences/{tag}/{externalId}/refresh` |
| `geofences.refreshIsochrones({ tag?, after?, computedBefore?, limit? })` | `POST /v1/geofences/refresh-isochrones` |
| `trips.list(params?)` / `create(input)` / `get(id)` / `update(id, input)` / `delete(id)` | `/v1/trips…` |
| `trips.skipStop(id, index)` | `POST /v1/trips/{id}/stops/{index}/skip` |
| `events.list(params?)` / `get(id)` / `delete(id)` / `verify(id, 'accepted' \| 'rejected' \| 'unverified')` | `/v1/events…` |
| `users.list(params?)` / `get(userId)` / `delete(userId)` / `search({ near, radius?, updatedAfter?, limit? })` | `/v1/users…`, `/v1/search/users` |
| `beacons.list(params?)` / `create(input)` / `get(tag, externalId)` / `upsert(tag, externalId, input)` / `delete(tag, externalId)` | `/v1/beacons…` |
| `places.list(params?)` / `create(input)` / `delete(id)` | `/v1/places…` |
| `fraud.block([{ userId, durationMs?, description? }])` / `fraud.unblock([userId])` | `/v1/fraud/block`, `/v1/fraud/unblock` |
| `fraud.check(input)` (a fix as `track` takes it, `userId` optional; paid plans) | `POST /v1/fraud/check` |
| `fraud.getUser(userId)` | `GET /v1/fraud/users/{userId}` |
| `fraud.listSignals({ userId?, code?, since?, before?, limit? })` | `GET /v1/fraud/signals` |
| `fraud.challenge({ platform, userId, deviceId })` (either key; paid plans) | `POST /v1/fraud/challenge` |
| `fraud.attest({ platform, userId, deviceId, nonce, token?, keyId?, attestation?, assertion? })` (either key; paid plans) | `POST /v1/fraud/attest` |
| `datasets.list()` / `create(input)` / `get(name)` / `update(name, input)` / `delete(name)` | `/v1/datasets…` |
| `datasets.addColumn(name, { name, type })` / `dropColumn(name, column)` | `/v1/datasets/{name}/columns…` |
| `datasets.listFeatures(name, { bbox?, filter?, properties?, limit?, cursor?, count? })` / `features(name, { bbox?, filter?, properties?, limit? })` (async iterator over every page) | `GET /v1/datasets/{name}/features` |
| `datasets.getFeature(name, id)` / `putFeature(name, id, feature)` / `patchFeature(name, id, { properties?, geometry? })` / `deleteFeature(name, id)` | `/v1/datasets/{name}/features/{id}` |
| `datasets.writeFeatures(name, { upsert?, patch?, delete? })` (up to 1000 in all, one transaction) | `POST /v1/datasets/{name}/features` |
| `datasets.import(name, file, { filename, mode?, idProperty?, layer?, autoColumns? })` / `getImport(name, id)` / `listImports(name)` | `/v1/datasets/{name}/import…` |
| `datasets.export(name, { bbox?, filter?, properties? })` | `GET /v1/datasets/{name}/export` |
| `tilesets.list()` / `create(input)` / `get(name)` / `update(name, input)` / `delete(name)` / `deploy(name)` | `/v1/tilesets…` |
| `tilesets.build(name)` / `listBuilds(name)` / `cancelBuild(name, buildId)` | `/v1/tilesets/{name}/build`, `…/builds…` |
| `georef.list()` / `upload(image, { name?, filename? })` / `get(id)` / `update(id, input)` / `publish(id)` / `delete(id)` | `/v1/georef/maps…` |
| `georef.image(id)` / `georef.download(id)` (binary) | `GET /v1/georef/maps/{id}/image`, `…/download` |

Hosted datasets: features are GeoJSON with your own `id`; their tiles, from tilesets (`tilesets`, below, or the
dashboard), follow every write. A dataset can also serve its own tiles, with no tileset: `tiles: true` on `create` or
`update` (off by default, as any key of the project, publishable ones in browsers too, then reads every column and
`external_id` through them; a tileset serves only the columns it lists). The dataset then has `tileJsonUrl`, `tileUrl`
and `eventsUrl` (`null` while `tiles` is off) and `tilesStatus` (`off`, `live`, or `quarantined` with
`tilesStatusReason` and `tilesQuarantinedUntil` while its tiles are paused after crashes of the tile server); a tileset
has the same three `tiles…` fields. `featuresUrl` is the dataset's GeoJSON endpoint. `datasets.import` sends the file (a string, `Blob`, `ArrayBuffer` or `Uint8Array`) as it is, and it and `export` wait
at least 2 minutes per attempt. Imports, `datasets.create` and `addColumn` are retried only after 429 `rate_limited`,
which the API sends before doing anything: after a timeout or a 5xx the first attempt may have worked. Ids and names of
`.` or `..` are refused in URL paths (URLs would resolve them); `deleteFeature` deletes such an id in a batch instead.

Reads take `filter`: `column:op[:value]` on a declared column, a string or a list of up to 10, all of which apply.
Ops are `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `in` (a comma list; `\,` is a comma in a value), `prefix` and `contains`
(text, case-insensitive), `isnull` and `notnull`. `properties` picks the columns returned (`[]` for none), and
`count: true` adds `count` and `countCapped` (stops past 100,000) to a page; `limit: 0` gives the count alone.
`export` takes `bbox`, `filter` and `properties` too. Errors: 400 `invalid_filter`, `invalid_properties` and
`filter_too_broad` (past the 8 s read timeout); 503 `reads_busy` is retried. `patchFeature` and a batch's `patch` set the
properties they name (`null` clears one), keep the rest and replace the geometry if given; a feature that isn't there
is 404 `not_found`.

```ts
await mapsocket.datasets.writeFeatures('stores', {
  upsert: [{ id: 'store-17', geometry: { type: 'Point', coordinates: [2.3522, 48.8566] }, properties: { status: 'open' } }],
  patch: [{ id: 'store-9', properties: { status: 'closed' } }],
});
await mapsocket.datasets.patchFeature('stores', 'store-17', { properties: { rating: 4.5 } });
for await (const store of mapsocket.datasets.features('stores', { bbox: [2, 48, 3, 49], filter: 'status:eq:open' })) {
  console.log(store.id);
}
const { count } = await mapsocket.datasets.listFeatures('stores', { filter: ['status:eq:open', 'rating:gte:4'], limit: 0, count: true });

// Its own live tiles, no tileset needed (every column is in them).
const stores = await mapsocket.datasets.update('stores', { tiles: true });
// stores.tileJsonUrl + '?key=pk_live_…'
```

### Tilesets

A tileset serves hosted datasets as vector tiles, one layer per dataset, made when first asked for and following every
write. Tilesets are named in paths. `create` makes it and starts it; if the start fails, the tileset is kept and the
result has `deployError` (`{ code, message }`) next to it: call `deploy` again. `update` takes what changes (`null`
clears `attribution` or `description`); new layers restart the tileset, and 503 `worker_unavailable` means the edit
was saved but couldn't be applied yet: `deploy` it. Other errors: 409 `conflict` (a taken name), 402 `plan_limit`
(tilesets or layers over the plan), 400 `invalid_tileset`, 400 `dashboard_only` (a tileset over your own database,
managed in the dashboard), 409 `dataset_in_use` on the datasets a tileset uses.

```ts
const { tileset, deployError } = await mapsocket.tilesets.create({
  name: 'stores',
  maxZoom: 16,
  layers: [{ dataset: 'stores', properties: ['status'] }, { dataset: 'districts', derivedPoints: ['point_on_surface'] }],
});
if (deployError) await mapsocket.tilesets.deploy('stores');
// Show it with a publishable key: `${tileset.tileJsonUrl}?key=pk_live_…`; `layerNames` are its source layers.
```

Pre-built tiles (Starter and up, within the plan's builds): `update(name, { tiles: 'built' })` has MapSocket build the
whole tileset into a file and serve that, still following every write; it's served on demand until the first build is
in. The tileset then has `tilesMode`, `build` (its open or last build), `builtAt` and `builtBytes`. `build(name)` builds
it again now (or returns the open build), `listBuilds(name)` gives the last 20, `cancelBuild(name, id)` stops an open
one, and `{ tiles: 'on_demand' }` turns them off. Errors: 402 `plan_limit` (the plan's built tilesets, builds a month or
space), 400 `not_built` (pre-built tiles off), 409 `not_running` (paused or failed: `deploy` it), 429 `build_backoff`
after two failed builds in a row (`retryAfter`; not retried).

```ts
await mapsocket.tilesets.update('stores', { tiles: 'built' });
const build = await mapsocket.tilesets.build('stores'); // { id, status: 'queued', … }
const [last] = await mapsocket.tilesets.listBuilds('stores'); // last.status: 'done' once it's served
```

### Georeferenced maps

Upload a scanned map, site plan or aerial photo, pair pixels with coordinates, pick a transform and publish it as
raster tiles and a Cloud-Optimized GeoTIFF. Secret key, reads included; not counted as API calls.

```ts
import { readFile, writeFile } from 'node:fs/promises';

let map = await mapsocket.georef.upload(await readFile('old-town.png'), { name: 'Old town', filename: 'old-town.png' });
map = await mapsocket.georef.update(map.id, {
  gcps: [
    { id: 'a', pixel: [120, 80], lngLat: [-9.1427, 38.7104] },
    { id: 'b', pixel: [3900, 140], lngLat: [-9.1336, 38.7139] },
    { id: 'c', pixel: [2100, 2900], lngLat: [-9.1381, 38.7052] },
  ],
  transform: 'polynomial1',
});
console.log(map.fit.rmse); // meters
map = await mapsocket.georef.publish(map.id); // status: 'processing'
while (map.status === 'processing') {
  await new Promise((r) => setTimeout(r, 5_000));
  map = await mapsocket.georef.get(map.id);
}
const tiff = await mapsocket.georef.download(map.id); // 404 not_published before the first publish
await writeFile('old-town.tif', new Uint8Array(await tiff.arrayBuffer()));
```

`upload` takes a `Blob` or `File`, an `ArrayBuffer`, a `Uint8Array` (a Node `Buffer`) or a `ReadableStream`, and sends
it as multipart/form-data. A stream is sent as it's read, never held in memory (Node, Bun, Deno and edge runtimes; in a
browser pass the `File`). The file name defaults to a `File`'s own, else `image`, and the map's name to the file name
without its extension. Images up to 200 MB and 400 megapixels: PNG, JPEG, TIFF, WebP, JPEG 2000, GIF or BMP. Errors:
402 `plan_limit` (the plan's maps), 413 `payload_too_large`, 400 for anything else, 503 `busy` while another upload to
the project is arriving. An upload waits at least 2 minutes per attempt (`timeoutMs` to change it).

`image` (the preview, for placing points: divide its pixels by `previewScale`) and `download` resolve to a
`DownloadedFile` once the headers are in: `arrayBuffer()`, `blob()`, or stream `body`, plus `contentType`,
`contentLength` and `filename`. The timeout covers the headers, not reading the body.

### Isochrone refresh

`geofences.refresh(tag, externalId)` asks the routing engine again for an isochrone's polygon, from its stored center,
minutes and mode; `isochroneComputedAt` says when it last was. No events are sent: each user's next `track` is
compared with the new area. `refreshIsochrones` does up to 25 per call; while `next` isn't `null`, pass it back as
`after`:

```ts
let after: string | undefined;
do {
  const { refreshed, failed, next, stopped } = await mapsocket.geofences.refreshIsochrones({
    tag: 'depots',
    computedBefore: new Date(Date.now() - 30 * 86_400_000),
    after,
  });
  console.log(refreshed.length, failed.length, stopped);
  after = next ?? undefined;
} while (after);
```

A project can recompute 1,000 isochrones an hour (single, bulk and dashboard together), then 429 `rate_limited` with
`retryAfter`. Other errors: 409 `not_isochrone` (circles, polygons), 409 `geofence_changed` (replaced meanwhile), 409
`refresh_running` (another bulk call is running), 502 `routing_unavailable` (the old polygon stays), 501
`routing_not_configured`. A failed isochrone in a bulk call is listed in `failed` and keeps its old polygon. Each
attempt that reaches the API spends recomputes, so both are retried only after 429 `rate_limited`; `refresh` waits at
least 30 s and `refreshIsochrones` 60 s (the API works for up to 20 s per call), or pass `{ timeoutMs }`.

### Trips with stops

With a secret key, a trip can have 1–25 ordered `stops` instead of a destination geofence: each a geofence
(`geofenceTag`, `geofenceExternalId`) or a point (`location`, `radius` in meters, default 100), with your own optional
`externalId` and `metadata`. The last stop is the destination. The trip then has `stops` (each with its `status`:
`pending`, `approaching`, `arrived` or `skipped`, and an `eta` on the current one) and `currentStopIndex`. Stops are
reached in order; `user.approaching_trip_stop` and `user.arrived_at_trip_stop` events carry
`data: { stopIndex, stopCount, stop }` (type `TripStopEvent`), and come with the destination events for the last stop.

```ts
const { trip } = await mapsocket.trips.create({
  externalId: 'route-77',
  userId: 'courier-7',
  stops: [
    { geofenceTag: 'stores', geofenceExternalId: 'lisbon-chiado', externalId: 'pickup' },
    { location: { type: 'Point', coordinates: [-9.1336, 38.7139] }, radius: 50, metadata: { parcel: 'A1' } },
    { location: { type: 'Point', coordinates: [-9.1501, 38.7223] } },
  ],
});
await mapsocket.trips.skipStop(trip.id, 1); // user.updated_trip; 400 for the last stop or one already done
```

A publishable key can't start a trip with stops (403 `secret_key_required`), and its responses and events show stops
without `metadata`.

### Project and task ids

`externalProjectId` and `externalTaskId` (1–128 characters each, both or neither) link a geofence or a trip to a task
in your app. Each project + task pair can have one geofence, and one active trip: a pair another geofence has, or
starting another user's trip for it while one is still active, is a 409 `task_taken` (completed, canceled and expired
trips don't count). On a trip they're secret key only (a publishable key gets 403 `secret_key_required`, and the
browser tracker's `startTrip` leaves them out), and a publishable key can't restart (reuse the `externalId` of) a trip
linked to a task either. Geofences and trips have them (`null` when not set); events and users
carry them in `geofence` / `trip` when set. `geofences.list`, `trips.list` and `events.list` filter by them (on
events, a geofence or a trip with them); `events.list({ tripId })` returns one trip's events (by its MapSocket id).
In a geofence import they're CSV columns or GeoJSON feature properties.

```ts
await mapsocket.geofences.upsert('zones', 'z1', {
  type: 'polygon',
  geometry: { type: 'Polygon', coordinates: [[[-9.15, 38.71], [-9.14, 38.71], [-9.14, 38.72], [-9.15, 38.71]]] },
  externalProjectId: 'proj-17',
  externalTaskId: 'task-204',
});
const [zone] = await mapsocket.geofences.list({ externalProjectId: 'proj-17', externalTaskId: 'task-204' });

const { trip } = await mapsocket.trips.create({ // secret key
  externalId: 'order-1001',
  userId: 'courier-7',
  destinationGeofenceTag: 'stores',
  destinationGeofenceExternalId: 'lisbon-chiado',
  externalProjectId: 'proj-17',
  externalTaskId: 'task-204',
});
const active = await mapsocket.trips.list({ externalProjectId: 'proj-17', status: ['started', 'approaching'] });
const events = await mapsocket.events.list({ tripId: trip.id });
```

From your server, pass the end user's IP as `ip` to `track` and `fraud.check` so the network signals (Tor,
datacenter, IP country) run on their address rather than your server's. Only secret-key calls can send it (with a publishable key the API
returns 400, and the connecting IP is used); without it, those signals are skipped. They run on paid plans once the project turns on network signals in its fraud settings.
MapSocket keeps only facts derived from the IP (returned as `fraud.network`), never the address.

Pass the device's IANA time zone as `timeZone` (e.g. `Europe/Lisbon`, at most 64 characters) to `track` and
`fraud.check` for the time-zone signal (`fraud_timezone_mismatch`), which compares it
with the zone at the coordinate. A name the API doesn't know is ignored (no signal); one over 64 characters is
refused with 400 `invalid_input`. The browser tracker sends it for you.

Device attestation (Play Integrity on Android, App Attest on iOS) normally runs inside the MapSocket mobile SDKs.
`fraud.challenge` and `fraud.attest` are for relaying it through your server for your own app: get a nonce, have the
app produce a token (Android) or an attestation or assertion (iOS) with it, and send that back. The verdict is stored
for the device and returned as `fraud.device` (`{ platform, verdict, attestedAt, expiresAt }`, or `null`), and a
failed verdict raises `fraud_integrity_failed` or `fraud_attestation_failed`. Both need a paid plan and attestation
turned on and set up in the project's fraud settings, else 402 `plan_limit`, 409 `attestation_off` or
`attestation_not_configured`. A nonce is single use and lasts 5 minutes: `attest` answers 400 `invalid_nonce` for a
used or expired one, and the fix is a new `challenge`. For that reason `attest` isn't retried after an error that may
have reached the API (a timeout, network error or 5xx), only after 429 `rate_limited`.
Other errors: 400 `invalid_attestation`, 409 `attestation_key_unknown` and 429 `rate_limited` (10 challenges a minute
per device and, with a publishable key, 60 a minute per client address).

A `track` response to a publishable key (an app or the browser tracker) has only `{ passed, device }` as
`user.fraud`, and its events leave out `user.blocked` and `user.unblocked`; secret-key calls, webhooks and `fraud.getUser` get the whole
state (score, level, signals, reasons, block state, network). The user's `recordedAt` is the stored fix's own time,
and `lastSeenAt` is when MapSocket received it, by the server's clock.

Dates may be passed as `Date` objects or ISO strings. Array filters (`types`, `tags`, `status`, `chains`,
`categories`) are sent comma-separated.

### Errors and retries

Every failure is a `MapSocketError` with `status` (HTTP status, or `0` when no response arrived), `code` (the API's
error code, e.g. `invalid_request`, `invalid_key`, `plan_limit`, `secret_key_required`, `origin_not_allowed`,
`not_found`, `rate_limited`, `monthly_quota_exceeded`; or `network_error` / `timeout`), `message` and, on 429,
`retryAfter` (seconds).

The client retries automatically, up to `maxRetries` (3) times with exponential backoff and jitter, only on
429 `rate_limited` (waiting the `Retry-After` the API sent), 502, 503, 504, network errors and timeouts. Other 4xx
errors, including 429 `monthly_quota_exceeded`, are never retried. Calls that aren't safe to send twice
(`fraud.attest`, dataset creates and imports, `addColumn`, `tilesets.create` and `build`, `georef.upload` and `publish`,
`geofences.refresh` and `refreshIsochrones`, `trips.skipStop`) are retried only after 429 `rate_limited`; a
`georef.upload` from a stream is never retried. `tilesets.update` isn't retried after 503 `worker_unavailable`, the
API's own answer that the edit was saved but not applied yet.

## Webhook quick start

MapSocket signs each delivery with `MapSocket-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
Verify it against the **raw** body:

```ts
import express from 'express';
import { verifyWebhook, type WebhookEvent } from '@mapsocket/sdk/webhooks';

const app = express();

app.post('/webhooks/mapsocket', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const delivery = await verifyWebhook<WebhookEvent>(
      req.body, // Buffer: the exact bytes received
      req.header('mapsocket-signature'),
      process.env.MAPSOCKET_WEBHOOK_SECRET!,
      300, // tolerance in seconds (default)
    );
    console.log(delivery.type, delivery.event.userId, delivery.event.geofence?.externalId);
    res.sendStatus(204);
  } catch {
    res.status(400).send('Invalid signature');
  }
});
```

`verifyWebhook` is async (it falls back to WebCrypto outside Node, e.g. in Cloudflare Workers or Deno). It throws a
`WebhookVerificationError` (a `MapSocketError`) with code `missing_signature`, `invalid_signature`,
`signature_expired` or `invalid_payload`. The comparison is constant-time. `signWebhookPayload(body, secret)` builds a
valid header for your own tests.

## Browser quick start

```ts
import { MapSocket } from '@mapsocket/sdk/browser';

MapSocket.initialize('pk_live_example'); // publishable key only; sk_ keys throw
MapSocket.setUserId('user-123'); // required before tracking; kept in localStorage

MapSocket.on('events', (events) => events.forEach((e) => console.log(e.type)));
MapSocket.on('error', (e) => console.warn(e.code, e.message));

const result = await MapSocket.trackOnce(); // one fix from navigator.geolocation, one POST /v1/track
MapSocket.startTracking('responsive'); // or 'efficient', 'continuous', or custom options
MapSocket.stopTracking();
```

| Call | |
|---|---|
| `initialize(publishableKey, { baseUrl?, logLevel?, timeoutMs?, maxRetries? })` | Set the key; resumes tracking if it was on |
| `setUserId(id)` / `getUserId()` | Required before tracking; persisted |
| `setDescription(text)` / `setMetadata(object)` | Sent with every location; persisted |
| `trackOnce({ desiredAccuracy? })` | One location now |
| `startTracking(preset \| { preset?, desiredIntervalSeconds?, distanceFilterMeters?, desiredAccuracy? })` | Track with `watchPosition` |
| `stopTracking()` / `isTracking()` | |
| `on('events' \| 'location' \| 'error', listener)` | Returns an unsubscribe function |
| `getContext(lat, lng)` / `searchPlaces(params)` / `getElevation(points, units?)` / `getElevationProfile(input)` | Publishable-key calls |
| `startTrip(input)` / `updateTrip(id, input)` | Trips for the current user (one destination; stops and project/task ids need a secret key) |
| `flushQueue()` / `queueLength()` | The offline queue |

Presets: `efficient` (about every 15 min after a significant move, low accuracy), `responsive` (about every 2–3 min
while moving, stops while stationary), `continuous` (about every 30 s, high accuracy).

Behaviour: fixes older than 2 minutes or less accurate than 1000 m are skipped; `stopped: true` is sent when the user
hasn't moved; `foreground` comes from the page's visibility; `deviceType` is `Web` and `deviceOS` is filled from the
user agent; `speed` and `course` come from the fix when the browser reports them; `webdriver` comes from
`navigator.webdriver` (it only adds to the fraud score); `timeZone` comes from `Intl` when the browser reports one; `deviceId` is a random id kept in localStorage. Failed track calls (offline, 5xx, rate limited) are kept
in localStorage (at most 50, oldest dropped) and replayed in order with their original `recordedAt` before the next
send, when the browser comes back online, and on the next `initialize`.

Browsers only report positions while the page is open, and many throttle or pause geolocation in background tabs.
The publishable key's allowed origins must include your site.

## Examples

- [`examples/node-server.ts`](examples/node-server.ts): geofences, tracking, context, trips and events.
- [`examples/webhook-express.ts`](examples/webhook-express.ts): an Express webhook endpoint.
- [`examples/browser.html`](examples/browser.html): browser tracking.

## Development

```sh
npm install
npm run typecheck
npm test
npm run build
```

Tests run against a mocked `fetch`; nothing calls the live API.

## License

MIT. Copyright (c) 2026 MapSocket.
