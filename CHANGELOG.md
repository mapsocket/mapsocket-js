# Changelog

All notable changes to `@mapsocket/sdk` are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [0.8.0] - 2026-12-30

### Added

- Pre-built tiles for tilesets: `UpdateTilesetInput.tiles` (`'built'` or `'on_demand'`, type `TilesMode`) turns them on
  and off; `tilesets.build(name)` (`POST /v1/tilesets/{name}/build`: the build queued, or the open one),
  `tilesets.listBuilds(name)` (`GET …/builds`, the last 20, newest first) and `tilesets.cancelBuild(name, buildId)`
  (`DELETE …/builds/{buildId}`). `Tileset` has `tilesMode`, `build`, `builtAt` and `builtBytes`. Types `TileBuild`,
  `TileBuildReason` and `TileBuildStatus`. `build` is retried only after 429 `rate_limited` (a build queued by a
  first attempt may end before a retry, which would then start another); 429 `build_backoff` is never retried.

## [0.7.0] - 2026-12-27

### Added

- A dataset's own tiles: `CreateDatasetInput.tiles` and `UpdateDatasetInput.tiles` (boolean, default `false`; not a
  boolean is 400 `invalid_dataset`) turn them on and off. `Dataset` has `featuresUrl`, `tiles`, `tilesStatus`
  (`off`, `live` or `quarantined`), `tilesStatusReason`, `tilesQuarantinedUntil`, and `tileJsonUrl`, `tileUrl` and
  `eventsUrl` (`null` while `tiles` is off). Type `DatasetTilesStatus`.
- `Tileset.tilesStatus` (`live`, `quarantined`, or `null` while not live), `tilesStatusReason` and
  `tilesQuarantinedUntil`. Type `TilesetTilesStatus`.
- Feature queries: `filter` (`column:op[:value]`, a string or a list of up to 10, each sent as a `filter` parameter
  of its own) and `properties` (the columns returned; `[]` for none) on `datasets.listFeatures`, `features` and
  `export`, and `export` takes `bbox` too. `listFeatures` takes `count: true`, and `FeaturePage` has `count` and
  `countCapped`. Types `FeatureQueryParams` and `ExportDatasetOptions`.
- `datasets.patchFeature(name, id, { properties?, geometry? })` (`PATCH /v1/datasets/{name}/features/{id}`): set the
  properties it names (`null` clears one), keep the rest, replace the geometry if given. `WriteFeaturesInput.patch`:
  the same in a batch, with each feature's `id`. Types `FeaturePatch` and `FeaturePatchInput`.

### Fixed

- `VERSION` (sent in the User-Agent) said `0.5.0` in 0.6.0. A test now keeps it equal to `package.json`'s version.

## [0.6.0] - 2026-12-26

- Event type `user.unblocked` (a block lifted through the API or dashboard, or a timed block that ran out), and
  `GeoEvent.data`: for `user.blocked` and `user.unblocked`, `source` (`rule`, `api`, `dashboard` or `expired`),
  `blockedUntil` and, for rule blocks, `rule`. `user.blocked` now also comes from API and dashboard blocks.

### Added

- `tilesets` (`/v1/tilesets…`, secret key): `list()`, `create(input)` (resolves to `{ tileset, deployError? }`: a
  tileset that couldn't start is kept, and `deployError` says why), `get(name)`, `update(name, input)` (503
  `worker_unavailable`: saved, not applied yet; not retried), `delete(name)` and `deploy(name)`. Types `Tileset`,
  `TilesetLayer`, `TilesetStatus`, `HostedLayerInput`, `DerivedPoints`, `CreateTilesetInput`, `UpdateTilesetInput`
  and `CreateTilesetResult`. `create` is retried only after 429 `rate_limited`.
- `georef` (`/v1/georef/maps…`, secret key): `list()`, `upload(image, { name?, filename?, timeoutMs? })`
  (multipart/form-data from a `Blob`/`File`, `ArrayBuffer`, `Uint8Array` or a streamed `ReadableStream`), `get(id)`,
  `update(id, { name?, gcps?, transform?, resampling?, cropPixels? })`, `publish(id)` (202, `status: 'processing'`),
  `delete(id)`, and `image(id)` / `download(id)`, which resolve to a `DownloadedFile` (the response, `body`,
  `arrayBuffer()`, `blob()`, `contentType`, `contentLength`, `filename`). `upload` and `publish` are retried only
  after 429 `rate_limited`; a streamed upload is never retried. Types `GeorefMap`, `GeorefGcp`, `GeorefFit`,
  `GeorefTransform`, `GeorefResampling`, `GeorefStatus`, `GeorefImage`, `UpdateGeorefInput`, `UploadGeorefOptions`
  and `DownloadedFile`.
- `elevation.profile({ line | polyline, precision?, samples? | spacing?, units? })` (`POST /v1/elevation/profile`,
  either key): length, min and max elevation, ascent, descent and the samples. `elevation(points)` works as before.
  The browser tracker has `getElevationProfile(input)`. Types `ElevationProfileInput`, `ElevationProfile`,
  `ElevationProfilePoint` and `LineStringGeometry`.
- `geofences.refresh(tag, externalId)` (`POST /v1/geofences/{tag}/{externalId}/refresh`): recompute an isochrone.
  `geofences.refreshIsochrones({ tag?, after?, computedBefore?, limit? })` (`POST /v1/geofences/refresh-isochrones`)
  resolves to `{ refreshed, failed, next, stopped }`. Both are retried only after 429 `rate_limited` (each attempt
  spends one of the project's hourly recomputes) and wait at least 30 s and 60 s per attempt (`{ timeoutMs }`). `Geofence.isochroneComputedAt`. Types `RefreshIsochronesInput`,
  `RefreshIsochronesResult` and `RefreshIsochronesStop`.
- Trips with stops: `CreateTripInput.stops` (1–25 geofence or point stops, secret key), `Trip.stops` and
  `Trip.currentStopIndex`, and `trips.skipStop(id, index)` (`POST /v1/trips/{id}/stops/{index}/skip`, retried only
  after 429 `rate_limited`). Event types `user.approaching_trip_stop` and `user.arrived_at_trip_stop` in
  `GEO_EVENT_TYPES`. Types `TripStop` (`metadata` optional: publishable keys don't get it), `TripStopInput`,
  `TripStopStatus`, `TripEta`, `TripStopEventData`, `TripStopEvent`, `BlockEventData` and `TripRef` (the type of
  `GeoEvent.trip`, with `currentStopIndex` and `stopCount` for trips with stops).
- Geofence project and task ids: `externalProjectId` and `externalTaskId` on `geofences.create` and `upsert` input
  (1–128 characters each, both or neither; 409 `task_taken` if another geofence has the pair), on `Geofence` (`null`
  when not set) and on `GeofenceRef` (events, users and checks; only when the geofence has them), and as
  `ListGeofencesParams` filters.
- `geofences.checkOne`: `GeofenceCheckResult.geofence.externalProjectId` / `externalTaskId` when the geofence has
  them, as the batch check's references have them.
- Trip project and task ids: `CreateTripInput.externalProjectId` and `externalTaskId` (secret key only, a publishable
  key gets 403 `secret_key_required`; 1–128 characters each, both or neither; 409 `task_taken` if another active trip
  has the pair), `Trip.externalProjectId` / `externalTaskId` (`null` when not set) and `TripRef.externalProjectId` /
  `externalTaskId` (only when the trip has them). The browser tracker's `startTrip` input leaves them out.
- Filters: `ListTripsParams.externalProjectId` / `externalTaskId`, and `ListEventsParams.tripId` (one trip's events,
  by its MapSocket id) and `externalProjectId` / `externalTaskId` (events at a geofence, or on a trip, with them).
- `Tilesets`, `Georef` and the `ElevationApi` type are exported.
- `TrackedUser.recordedAt`: the stored location's own time (the fix's `recordedAt`). `lastSeenAt` is now documented
  as the server's clock when the fix arrived, which is what the API returns.
- Types `PublicFraudState` (`{ passed, device }`, what a `track` response to a publishable key has as `user.fraud`)
  and `FullFraudState` (the whole object, as secret-key responses, webhooks and `fraud.getUser` return it).

### Changed

- `FraudState` (the type of `TrackedUser.fraud`) now marks every field but `passed` and `device` optional and
  "Secret key only": the API no longer returns score, level, signals, reasons, block and bypass state or network
  facts to a publishable key. Code that read those fields as always present may need a `?.` or a check.
  `FraudUserResult.fraud` (`fraud.getUser`) is `FullFraudState`, so it is unchanged in practice.
- `MapSocket.elevation` is now a property (a function with `profile` on it) rather than a prototype method. Calls
  are unchanged.
- The browser tracker's `startTrip` input leaves out `stops` (a publishable key can't start a trip with stops).
- Docs: a `track` response to a publishable key leaves out `user.blocked` events, and `fraud.challenge` has a
  per-client-address limit with a publishable key (60 a minute) besides the per-device one.

## [0.5.0] - 2026-12-25

### Added

- `fraud.challenge({ platform, userId, deviceId })` (`POST /v1/fraud/challenge`) and `fraud.attest(input)`
  (`POST /v1/fraud/attest`): relay device attestation (Play Integrity, App Attest) for your own app through your
  server, with either key. The mobile SDKs normally do this themselves. New types `FraudChallengeInput`,
  `FraudChallenge`, `FraudAttestInput` and `FraudAttestResult`.
- `FraudState.device` and `FraudCheck.device` (type `FraudDevice`): the device's platform, attestation verdict,
  `attestedAt` and `expiresAt`, or `null`. Types `FraudDevicePlatform` and `FraudDeviceVerdict` (tolerates new values).
- Track and `fraud.check` input `timeZone`: the device's IANA time zone. The browser tracker sends it from `Intl`.
- `FRAUD_SIGNAL_CODES` gains `fraud_integrity_failed`, `fraud_attestation_failed`, `fraud_no_attestation` and
  `fraud_timezone_mismatch`.

### Fixed

- README: the note on `ip` no longer splits the methods table.

## [0.4.0] - 2026-12-24

### Added

- `FraudState.network` and `FraudCheck.network` (type `FraudNetwork`): the IP's country, ASN, AS organisation and
  network kinds, or `null` when the network signals didn't run. The address itself is never returned.
- Track and `fraud.check` input `ip`: the end user's IP for the network fraud signals, sent from your server with a
  secret key.
- `FRAUD_SIGNAL_CODES` gains the network codes `fraud_ip_tor`, `fraud_ip_datacenter`, `fraud_ip_vpn`,
  `fraud_ip_proxy`, `fraud_ip_country_mismatch` and `fraud_ip_far`.

## [0.3.0] - 2026-12-24

### Added

- `fraud.check(input)` (`POST /v1/fraud/check`, paid plans): score a fix the way `track` would, without storing it.
  Returns `{ fraud, country }` with the score, level, signals, `wouldSuppressEvents` and `wouldBlock`.
- `fraud.getUser(userId)` (`GET /v1/fraud/users/{userId}`): a user's fraud state and latest signals.
- `fraud.listSignals({ userId?, code?, since?, before?, limit? })` (`GET /v1/fraud/signals`): signal history, newest
  first.
- Track inputs `speed` (m/s), `course` (degrees), `emulator`, `rooted` and `webdriver`.
- `FraudState` gains `score`, `level`, `signals` and `blockDescription`. New types `FraudSignal`,
  `FraudSignalRecord`, `FraudLevel`, `FraudSignalCode`, `FraudCheckInput`, `FraudCheckResult`, `FraudUserResult`,
  `ListFraudSignalsParams`, and the `FRAUD_SIGNAL_CODES` list. Levels and codes tolerate new values.
- Event types `user.failed_fraud_check` and `user.blocked`.
- `@mapsocket/sdk/browser` sends `webdriver` from `navigator.webdriver`, and `speed` and `course` from the fix when
  the browser reports them.

## [0.2.0] - 2026-12-24

### Added

- `datasets` resource for hosted datasets: create, read, rename and delete datasets; add and drop columns; read
  features by id or in pages (`listFeatures`, and `features()` to iterate every page); `putFeature`, `deleteFeature`
  and `writeFeatures` (up to 1000 upserts and deletes in one transaction); file imports with `import`, `getImport` and
  `listImports`; and `export` as one GeoJSON FeatureCollection.
- Types: `Dataset`, `DatasetColumn`, `Feature`, `FeatureInput`, `FeaturePage`, `WriteFeaturesResult`,
  `DatasetImport` and their inputs.

### Fixed

- A path segment of `.` or `..` (a geofence tag, a feature id…) is refused with `invalid_request`. URLs resolve these,
  escaped or not, so the request used to reach a different endpoint.

## [0.1.0] - 2026-12-11

### Added

- `MapSocket` server client (secret or publishable key) with `geofences`, `trips`, `events`, `users`, `beacons`,
  `places` and `fraud` resources, plus `track()`, `context()`, `searchPlaces()` and `elevation()`.
- Full TypeScript types for every request and response; event types as a string union that tolerates new values.
- `MapSocketError { status, code, message, retryAfter? }` for every failure.
- Automatic retries (up to 3, exponential backoff with jitter, `Retry-After` honoured) on 429 `rate_limited`,
  502/503/504 and network errors; 10 s timeout per attempt.
- `@mapsocket/sdk/webhooks`: `verifyWebhook()` and `signWebhookPayload()` (node:crypto, WebCrypto fallback).
- `@mapsocket/sdk/browser`: publishable-key tracker with `trackOnce()`, `startTracking()` presets
  (`efficient`, `responsive`, `continuous`), event listeners and an offline queue in localStorage.
- ESM and CommonJS builds, zero runtime dependencies.
