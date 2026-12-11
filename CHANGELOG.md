# Changelog

All notable changes to `@mapsocket/sdk` are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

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
