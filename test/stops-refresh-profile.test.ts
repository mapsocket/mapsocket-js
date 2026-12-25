import { afterEach, describe, expect, it, vi } from 'vitest';
import { GEO_EVENT_TYPES, MapSocket, MapSocketError, type GeoEvent, type TripStopEvent } from '../src/index.js';
import { MapSocketBrowser, type StorageLike } from '../src/browser.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch'], maxRetries = 2) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries });
}

afterEach(() => {
  vi.useRealTimers();
});

/* ------------------------------------------------------------------ elevation profile */

const profile = {
  units: 'm',
  length: 1523.4,
  minElevation: 102.5,
  maxElevation: 188,
  ascent: 85.5,
  descent: 0,
  elevations: [
    { latitude: 45.83, longitude: 6.86, distance: 0, elevation: 102.5 },
    { latitude: 45.84, longitude: 6.87, distance: 1523.4, elevation: null },
  ],
};

describe('elevation.profile', () => {
  it('POSTs a LineString with samples and units, and returns the profile', async () => {
    const m = mockFetch(json(200, profile));
    const line = { type: 'LineString' as const, coordinates: [[6.86, 45.83], [6.87, 45.84]] as [number, number][] };
    expect(await client(m.fetch).elevation.profile({ line, samples: 2, units: 'm' })).toEqual(profile);
    const call = m.calls[0]!;
    expect(`${call.method} ${call.url}`).toBe(`POST ${BASE}/v1/elevation/profile`);
    expect(call.headers['Content-Type']).toBe('application/json');
    expect(call.body).toEqual({ line, samples: 2, units: 'm' });
  });

  it('takes an encoded polyline with precision and spacing, and works with a publishable key', async () => {
    const m = mockFetch(json(200, { ...profile, units: 'ft' }));
    const ms = new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch });
    expect((await ms.elevation.profile({ polyline: '_p~iF~ps|U_ulLnnqC', precision: 5, spacing: 1000, units: 'ft' })).units).toBe('ft');
    expect(m.calls[0]!.headers.Authorization).toBe('pk_live_example');
    expect(m.calls[0]!.body).toEqual({ polyline: '_p~iF~ps|U_ulLnnqC', precision: 5, spacing: 1000, units: 'ft' });
  });

  it('elevation(points) still works as a call next to .profile', async () => {
    const m = mockFetch(json(200, { units: 'm', elevations: [{ latitude: 1, longitude: 2, elevation: 3 }] }));
    const res = await client(m.fetch).elevation([{ latitude: 1, longitude: 2 }]);
    expect(res.elevations[0]!.elevation).toBe(3);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/elevation?locations=1%2C2`);
  });

  it('a 400 (too many samples for the spacing) comes back as a MapSocketError; a 503 is retried (read-only)', async () => {
    const bad = mockFetch(apiError(400, 'invalid_request', 'Use a spacing of at least 16 m.'));
    await expect(client(bad.fetch).elevation.profile({ polyline: 'abc', spacing: 1 })).rejects.toMatchObject({
      status: 400,
      message: 'Use a spacing of at least 16 m.',
    });
    expect(bad.calls).toHaveLength(1);

    vi.useFakeTimers();
    const busy = mockFetch(apiError(503, 'unavailable'), json(200, profile));
    const p = client(busy.fetch).elevation.profile({ polyline: 'abc' });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(p).resolves.toEqual(profile);
    expect(busy.calls).toHaveLength(2);
  });

  it('types refuse line and polyline together, and samples with spacing', () => {
    const line = { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] as [number, number][] };
    const ms = client(mockFetch(json(200, profile)).fetch);
    // @ts-expect-error one of line or polyline
    void ms.elevation.profile({ line, polyline: 'x' }).catch(() => {});
    // @ts-expect-error at most one of samples and spacing
    void ms.elevation.profile({ line, samples: 10, spacing: 10 }).catch(() => {});
  });

  it('the browser tracker has getElevationProfile', async () => {
    const map = new Map<string, string>();
    const storage: StorageLike = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
    const m = mockFetch(json(200, profile));
    const t = new MapSocketBrowser();
    t.initialize('pk_live_example', { fetch: m.fetch, storage, maxRetries: 0, logLevel: 'none' });
    expect(await t.getElevationProfile({ polyline: 'abc', samples: 2 })).toEqual(profile);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/elevation/profile`);
    expect(m.calls[0]!.body).toEqual({ polyline: 'abc', samples: 2 });
  });
});

/* ------------------------------------------------------------------ isochrone refresh */

const isochrone = {
  id: 'g1',
  type: 'isochrone',
  tag: 'depots',
  externalId: 'north',
  minutes: 10,
  mode: 'car',
  isochroneComputedAt: '2026-12-25T12:00:00.000Z',
};

describe('geofences.refresh', () => {
  it('POSTs to the geofence and returns it with isochroneComputedAt', async () => {
    const m = mockFetch(json(200, { geofence: isochrone }));
    const g = await client(m.fetch).geofences.refresh('depots', 'north/1');
    expect(g.isochroneComputedAt).toBe('2026-12-25T12:00:00.000Z');
    expect(`${m.calls[0]!.method} ${m.calls[0]!.url}`).toBe(`POST ${BASE}/v1/geofences/depots/north%2F1/refresh`);
    expect(m.calls[0]!.body).toBeUndefined();
  });

  it.each([
    [409, 'not_isochrone'],
    [409, 'geofence_changed'],
    [404, 'not_found'],
    [501, 'routing_not_configured'],
    [502, 'routing_unavailable'],
  ])('%i %s is thrown at once, not retried', async (status, code) => {
    const m = mockFetch(apiError(status, code));
    const err = await client(m.fetch).geofences.refresh('depots', 'north').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err).toMatchObject({ status, code });
    expect(m.calls).toHaveLength(1);
  });

  it('is not retried after a timeout, a network error or any 5xx: each attempt may spend a recompute', async () => {
    for (const r of [new Response('Bad Gateway', { status: 502 }), apiError(503, 'unavailable'), apiError(504, 'gateway_timeout'), new TypeError('fetch failed')]) {
      const m = mockFetch(r);
      await expect(client(m.fetch).geofences.refresh('depots', 'north')).rejects.toBeInstanceOf(MapSocketError);
      expect(m.calls).toHaveLength(1);
    }
  });

  it('waits at least 30 s (single) and 60 s (bulk), or the client or call timeout if longer', async () => {
    const seen: number[] = [];
    const real = globalThis.setTimeout;
    const spy = (fn: () => void, ms?: number) => (seen.push(ms ?? 0), real(fn, ms));
    globalThis.setTimeout = spy as typeof setTimeout;
    try {
      const m = mockFetch((c) => (c.url.endsWith('/refresh') ? json(200, { geofence: isochrone }) : json(200, { refreshed: [] })));
      const ms = client(m.fetch);
      await ms.geofences.refresh('depots', 'north');
      await ms.geofences.refreshIsochrones();
      await ms.geofences.refresh('depots', 'north', { timeoutMs: 5_000 });
      const slow = new MapSocket({ secretKey: 'sk_live_example', fetch: m.fetch, timeoutMs: 90_000 });
      await slow.geofences.refresh('depots', 'north');
      await slow.geofences.refreshIsochrones({}, { timeoutMs: 120_000 });
    } finally {
      globalThis.setTimeout = real;
    }
    expect(seen).toEqual([30_000, 60_000, 5_000, 90_000, 120_000]);
  });

  it('429 rate_limited: waits a short Retry-After, and gives up at once on the hourly allowance (an hour)', async () => {
    vi.useFakeTimers();
    const short = mockFetch(apiError(429, 'rate_limited', 'Retry in 2s.', { 'retry-after': '2' }), json(200, { geofence: isochrone }));
    const p = client(short.fetch).geofences.refresh('depots', 'north');
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toEqual(isochrone);
    expect(short.calls).toHaveLength(2);

    const hourly = mockFetch(apiError(429, 'rate_limited', 'Retry in 43 min.', { 'retry-after': '2580' }));
    await expect(client(hourly.fetch).geofences.refresh('depots', 'north')).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
      retryAfter: 2580,
    });
    expect(hourly.calls).toHaveLength(1);
  });
});

describe('geofences.refreshIsochrones', () => {
  const page = {
    refreshed: [{ id: 'g1', tag: 'depots', externalId: 'north', isochroneComputedAt: '2026-12-25T12:00:00.000Z' }],
    failed: [{ id: 'g2', tag: 'depots', externalId: 'south', error: { code: 'routing_unavailable', message: 'down' } }],
    next: 'g2',
    stopped: 'time_limit',
  };

  it('sends the filters (a Date as ISO) and returns refreshed, failed, next and stopped', async () => {
    const m = mockFetch(json(200, page));
    const res = await client(m.fetch).geofences.refreshIsochrones({
      tag: 'depots',
      after: '00000000-0000-0000-0000-000000000001',
      computedBefore: new Date('2026-12-01T00:00:00Z'),
      limit: 10,
    });
    expect(res).toEqual(page);
    expect(`${m.calls[0]!.method} ${m.calls[0]!.url}`).toBe(`POST ${BASE}/v1/geofences/refresh-isochrones`);
    expect(m.calls[0]!.body).toEqual({
      tag: 'depots',
      after: '00000000-0000-0000-0000-000000000001',
      computedBefore: '2026-12-01T00:00:00.000Z',
      limit: 10,
    });
  });

  it('with no input sends {} (every isochrone), and fills in a sparse answer', async () => {
    const m = mockFetch(json(200, { refreshed: [] }));
    expect(await client(m.fetch).geofences.refreshIsochrones()).toEqual({ refreshed: [], failed: [], next: null, stopped: null });
    expect(m.calls[0]!.body).toEqual({});
  });

  it('pages with next until it is null', async () => {
    const m = mockFetch(json(200, { ...page, stopped: null }), json(200, { refreshed: [], failed: [], next: null, stopped: null }));
    const ms = client(m.fetch);
    let after: string | undefined;
    let calls = 0;
    do {
      const res = await ms.geofences.refreshIsochrones({ after });
      after = res.next ?? undefined;
      calls++;
    } while (after);
    expect(calls).toBe(2);
    expect(m.calls[1]!.body).toEqual({ after: 'g2' });
  });

  it('is never retried after a 5xx or timeout; retried after 429 rate_limited; 409 refresh_running thrown', async () => {
    for (const status of [502, 503, 504]) {
      const m = mockFetch(apiError(status, 'server_error'));
      await expect(client(m.fetch).geofences.refreshIsochrones()).rejects.toMatchObject({ status });
      expect(m.calls).toHaveLength(1);
    }
    const net = mockFetch(new TypeError('fetch failed'));
    await expect(client(net.fetch).geofences.refreshIsochrones()).rejects.toMatchObject({ code: 'network_error' });
    expect(net.calls).toHaveLength(1);

    const limited = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '0' }), json(200, page));
    expect(await client(limited.fetch).geofences.refreshIsochrones()).toEqual(page);
    expect(limited.calls).toHaveLength(2);

    const running = mockFetch(apiError(409, 'refresh_running', 'already being recomputed'));
    await expect(client(running.fetch).geofences.refreshIsochrones()).rejects.toMatchObject({ status: 409, code: 'refresh_running' });
    expect(running.calls).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ trips with stops */

const stop = (index: number, status: string, extra: Record<string, unknown> = {}) => ({
  index,
  externalId: `drop-${index}`,
  geofenceTag: null,
  geofenceExternalId: null,
  location: { type: 'Point', coordinates: [-9.14 + index / 100, 38.71] },
  radius: 100,
  status,
  approachingAt: null,
  arrivedAt: null,
  skippedAt: null,
  eta: null,
  ...extra,
});

describe('trips with stops', () => {
  it('creates a trip with geofence and point stops, and reads stops and currentStopIndex', async () => {
    const trip = {
      id: 't1',
      externalId: 'route-77',
      userId: 'courier-7',
      status: 'started',
      stops: [stop(0, 'pending', { metadata: { parcel: 'A1' }, eta: { duration: 4, distance: 1200, source: 'routing' } }), stop(1, 'pending')],
      currentStopIndex: 0,
    };
    const m = mockFetch(json(201, { trip, events: [{ id: 'e1', type: 'user.started_trip' }] }));
    const input = {
      externalId: 'route-77',
      userId: 'courier-7',
      stops: [
        { geofenceTag: 'stores', geofenceExternalId: 'chiado', externalId: 'drop-0', metadata: { parcel: 'A1' } },
        { location: { type: 'Point' as const, coordinates: [-9.13, 38.71] as [number, number] }, radius: 50 },
      ],
    };
    const res = await client(m.fetch).trips.create(input);
    expect(m.calls[0]!.body).toEqual(input);
    expect(res.trip.stops).toHaveLength(2);
    expect(res.trip.currentStopIndex).toBe(0);
    expect(res.trip.stops![0]!.eta?.source).toBe('routing');
    expect(res.trip.stops![0]!.metadata).toEqual({ parcel: 'A1' });
    expect(res.events).toHaveLength(1);
  });

  it('types refuse a stop that is both a geofence and a point', () => {
    const ms = client(mockFetch(json(201, { trip: {}, events: [] })).fetch);
    void ms.trips
      .create({
        externalId: 'r',
        userId: 'u',
        stops: [
          // @ts-expect-error a stop is a geofence or a point, not both
          { geofenceTag: 'a', geofenceExternalId: 'b', location: { type: 'Point', coordinates: [0, 0] } },
        ],
      })
      .catch(() => {});
  });

  it('a publishable key gets 403 secret_key_required for stops; its stops have no metadata', async () => {
    const refused = mockFetch(apiError(403, 'secret_key_required', 'A trip with stops needs a secret key (sk_live_…).'));
    const pk = new MapSocket({ publishableKey: 'pk_live_example', fetch: refused.fetch });
    await expect(
      pk.trips.create({ externalId: 'r', userId: 'u', stops: [{ location: { type: 'Point', coordinates: [0, 0] } }] }),
    ).rejects.toMatchObject({ status: 403, code: 'secret_key_required' });

    // A track response to a publishable key: user.trip's stops without metadata.
    const m = mockFetch(json(200, { user: { userId: 'u', trip: { id: 't1', stops: [stop(0, 'approaching')], currentStopIndex: 0 } }, events: [], geofences: [] }));
    const res = await new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch }).track({ userId: 'u', latitude: 0, longitude: 0 });
    expect(res.user?.trip?.stops?.[0]?.metadata).toBeUndefined();
  });

  it('skipStop POSTs to the stop by index and returns the trip and its user.updated_trip event', async () => {
    const trip = { id: 't1', externalId: 'route-77', userId: 'u', status: 'started', stops: [stop(0, 'arrived'), stop(1, 'skipped'), stop(2, 'pending')], currentStopIndex: 2 };
    const event = { id: 'e9', type: 'user.updated_trip', userId: 'u', createdAt: 'x', data: { stopIndex: 1, stopCount: 3, stop: trip.stops[1] } };
    const m = mockFetch(json(200, { trip, events: [event] }));
    const res = await client(m.fetch).trips.skipStop('route-77', 1);
    expect(`${m.calls[0]!.method} ${m.calls[0]!.url}`).toBe(`POST ${BASE}/v1/trips/route-77/stops/1/skip`);
    expect(res.trip.currentStopIndex).toBe(2);
    expect((res.events[0] as TripStopEvent).data.stopIndex).toBe(1);
  });

  it('skipStop refuses a bad index without calling the API, and is retried after 429 only', async () => {
    const m = mockFetch(json(200, { trip: {}, events: [] }));
    for (const i of [-1, 1.5, Number.NaN]) {
      await expect(client(m.fetch).trips.skipStop('t1', i)).rejects.toMatchObject({ code: 'invalid_request' });
    }
    expect(m.calls).toHaveLength(0);

    const lost = mockFetch(apiError(503, 'unavailable'));
    await expect(client(lost.fetch).trips.skipStop('t1', 0)).rejects.toMatchObject({ status: 503 });
    expect(lost.calls).toHaveLength(1);

    const limited = mockFetch(apiError(429, 'rate_limited', 'x', { 'retry-after': '0' }), json(200, { trip: { id: 't1' } }));
    expect(await client(limited.fetch).trips.skipStop('t1', 0)).toEqual({ trip: { id: 't1' }, events: [] });
    expect(limited.calls).toHaveLength(2);

    for (const [status, code] of [
      [400, 'invalid_request'],
      [404, 'not_found'],
      [409, 'trip_changed'],
    ] as const) {
      const e = mockFetch(apiError(status, code));
      await expect(client(e.fetch).trips.skipStop('t1', 0)).rejects.toMatchObject({ status, code });
    }
  });

  it('knows the stop event types, and their data and trip ref are typed', () => {
    expect(GEO_EVENT_TYPES).toContain('user.approaching_trip_stop');
    expect(GEO_EVENT_TYPES).toContain('user.arrived_at_trip_stop');
    const e: GeoEvent = {
      id: 'e1',
      type: 'user.arrived_at_trip_stop',
      userId: 'u',
      createdAt: 'x',
      trip: { id: 't1', externalId: 'route-77', status: 'started', currentStopIndex: 1, stopCount: 3 },
      data: { stopIndex: 0, stopCount: 3, stop: stop(0, 'arrived') },
    };
    expect(e.trip?.stopCount).toBe(3);
    if (e.type === 'user.arrived_at_trip_stop') expect((e as TripStopEvent).data.stop.status).toBe('arrived');
  });
});
