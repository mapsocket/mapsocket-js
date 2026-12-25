# Changelog

All notable changes to `@mapsocket/sdk` are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

- Event type `user.unblocked` (a block lifted through the API or dashboard, or a timed block that ran out), and
  `GeoEvent.data`: for `user.blocked` and `user.unblocked`, `source` (`rule`, `api`, `dashboard` or `expired`),
  `blockedUntil` and, for rule blocks, `rule`. `user.blocked` now also comes from API and dashboard blocks.

### Added

- `TrackedUser.recordedAt`: the stored location's own time (the fix's `recordedAt`). `lastSeenAt` is now documented
  as the server's clock when the fix arrived, which is what the API returns.
- Types `PublicFraudState` (`{ passed, device }`, what a `track` response to a publishable key has as `user.fraud`)
  and `FullFraudState` (the whole object, as secret-key responses, webhooks and `fraud.getUser` return it).

### Changed

- `FraudState` (the type of `TrackedUser.fraud`) now marks every field but `passed` and `device` optional and
  "Secret key only": the API no longer returns score, level, signals, reasons, block and bypass state or network
  facts to a publishable key. Code that read those fields as always present may need a `?.` or a check.
  `FraudUserResult.fraud` (`fraud.getUser`) is `FullFraudState`, so it is unchanged in practice.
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
