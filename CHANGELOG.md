# Changelog

All notable changes to `@mapsocket/sdk` are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [0.2.0] - Unreleased

### Added

- `datasets` resource for hosted datasets: create, read, rename and delete datasets; add and drop columns; read
  features by id or in pages (`listFeatures`, and `features()` to iterate every page); `putFeature`, `deleteFeature`
  and `writeFeatures` (up to 1000 upserts and deletes in one transaction); file imports with `import`, `getImport` and
  `listImports`; and `export` as one GeoJSON FeatureCollection.
- Types: `Dataset`, `DatasetColumn`, `Feature`, `FeatureInput`, `FeaturePage`, `WriteFeaturesResult`,
  `DatasetImport` and their inputs.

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
