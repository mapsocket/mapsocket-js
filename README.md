# MapSocket JavaScript SDK

The official JavaScript and TypeScript SDK for [MapSocket](https://mapsocket.com): geofencing, trips, location
context, place search and elevation. Works in Node 20+, Bun, Deno, edge runtimes and browsers. ESM and CommonJS,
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
| `pk_live_…` publishable | apps, browsers | `track`, `context`, `searchPlaces`, `elevation`, geofence search and checks, trip create/update |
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
| `geofences.list(params?)` / `create(input)` / `get(tag, externalId)` / `upsert(tag, externalId, input)` / `delete(tag, externalId)` | `/v1/geofences…` |
| `geofences.import({ featureCollection, … } \| { csv })` | `POST /v1/geofences/import` |
| `geofences.search({ near, radius?, tags?, limit? })` | `GET /v1/search/geofences` |
| `geofences.check({ points, tag? })` | `POST /v1/geofences/check` |
| `geofences.checkOne(tag, externalId, { latitude, longitude })` | `GET /v1/geofences/{tag}/{externalId}/check` |
| `geofences.listUsers(tag, externalId, { limit? })` | `GET /v1/geofences/{tag}/{externalId}/users` |
| `trips.list(params?)` / `create(input)` / `get(id)` / `update(id, input)` / `delete(id)` | `/v1/trips…` |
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
| `datasets.listFeatures(name, { bbox?, limit?, cursor? })` / `features(name, { bbox?, limit? })` (async iterator over every page) | `GET /v1/datasets/{name}/features` |
| `datasets.getFeature(name, id)` / `putFeature(name, id, feature)` / `deleteFeature(name, id)` | `/v1/datasets/{name}/features/{id}` |
| `datasets.writeFeatures(name, { upsert?, delete? })` (up to 1000, one transaction) | `POST /v1/datasets/{name}/features` |
| `datasets.import(name, file, { filename, mode?, idProperty?, layer?, autoColumns? })` / `getImport(name, id)` / `listImports(name)` | `/v1/datasets/{name}/import…` |
| `datasets.export(name)` | `GET /v1/datasets/{name}/export` |

Hosted datasets: features are GeoJSON with your own `id`; their tiles, from tilesets made in the dashboard, follow every
write. `datasets.import` sends the file (a string, `Blob`, `ArrayBuffer` or `Uint8Array`) as it is, and it and `export` wait
at least 2 minutes per attempt. Imports, `datasets.create` and `addColumn` are retried only after 429 `rate_limited`,
which the API sends before doing anything: after a timeout or a 5xx the first attempt may have worked. Ids and names of
`.` or `..` are refused in URL paths (URLs would resolve them); `deleteFeature` deletes such an id in a batch instead.

```ts
await mapsocket.datasets.writeFeatures('stores', {
  upsert: [{ id: 'store-17', geometry: { type: 'Point', coordinates: [2.3522, 48.8566] }, properties: { status: 'open' } }],
});
for await (const store of mapsocket.datasets.features('stores', { bbox: [2, 48, 3, 49] })) console.log(store.id);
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
(`fraud.attest`, dataset creates and imports, `addColumn`) are retried only after 429 `rate_limited`.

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
| `getContext(lat, lng)` / `searchPlaces(params)` / `getElevation(points, units?)` | Publishable-key calls |
| `startTrip(input)` / `updateTrip(id, input)` | Trips for the current user |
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
