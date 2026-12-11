import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapSocket, MapSocketError, VERSION } from '../src/index.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch'], extra: Record<string, unknown> = {}) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, ...extra });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('construction', () => {
  it('needs exactly one key of the right kind', () => {
    expect(() => new MapSocket({})).toThrow(/key is required/);
    expect(() => new MapSocket({ secretKey: 'sk_live_example', publishableKey: 'pk_live_example' })).toThrow(/not both/);
    expect(() => new MapSocket({ secretKey: 'pk_live_example' })).toThrow(/sk_live/);
    expect(() => new MapSocket({ publishableKey: 'sk_live_example' })).toThrow(/pk_live/);
    expect(new MapSocket({ publishableKey: 'pk_live_example' }).keyType).toBe('publishable');
  });

  it('refuses a secret key in a browser page unless explicitly allowed', () => {
    vi.stubGlobal('window', { document: {} });
    expect(() => new MapSocket({ secretKey: 'sk_live_example' })).toThrow(/never ship in browsers/);
    expect(() => new MapSocket({ secretKey: 'sk_live_example', dangerouslyAllowBrowser: true })).not.toThrow();
    expect(() => new MapSocket({ publishableKey: 'pk_live_example' })).not.toThrow();
  });
});

describe('requests', () => {
  it('sends the key as the Authorization header, a User-Agent and JSON', async () => {
    const m = mockFetch(json(200, { user: { userId: 'u1' }, events: [], geofences: [] }));
    const res = await client(m.fetch).track({ userId: 'u1', latitude: 38.7, longitude: -9.1, recordedAt: new Date(0) });
    expect(res.user?.userId).toBe('u1');
    const call = m.calls[0]!;
    expect(call.url).toBe(`${BASE}/v1/track`);
    expect(call.method).toBe('POST');
    expect(call.headers.Authorization).toBe('sk_live_example');
    expect(call.headers['User-Agent']).toBe(`mapsocket-node/${VERSION}`);
    expect(call.headers['Content-Type']).toBe('application/json');
    expect(call.body).toEqual({ userId: 'u1', latitude: 38.7, longitude: -9.1, recordedAt: '1970-01-01T00:00:00.000Z' });
  });

  it('uses a custom baseUrl (with or without /v1 and trailing slash)', async () => {
    const m = mockFetch(json(200, { geofences: [] }));
    await client(m.fetch, { baseUrl: 'http://localhost:8787/v1/' }).geofences.list();
    expect(m.calls[0]!.url).toBe('http://localhost:8787/v1/geofences');
  });

  it('encodes query parameters: lat,lng pairs, arrays, dates', async () => {
    const m = mockFetch(json(200, { events: [] }), json(200, { places: [] }), json(200, { units: 'ft', elevations: [] }));
    const ms = client(m.fetch);
    await ms.events.list({
      types: ['user.entered_geofence', 'user.exited_geofence'],
      createdAfter: new Date('2026-01-01T00:00:00Z'),
      limit: 10,
    });
    await ms.searchPlaces({ near: { latitude: 38.71, longitude: -9.14 }, categories: ['cafe', 'restaurant'], radius: 500 });
    await ms.elevation(
      [
        { latitude: 1, longitude: 2 },
        { latitude: 3, longitude: 4 },
      ],
      { units: 'ft' },
    );
    expect(m.calls[0]!.url).toBe(
      `${BASE}/v1/events?types=user.entered_geofence%2Cuser.exited_geofence&createdAfter=2026-01-01T00%3A00%3A00.000Z&limit=10`,
    );
    expect(m.calls[1]!.url).toBe(`${BASE}/v1/search/places?near=38.71%2C-9.14&radius=500&categories=cafe%2Crestaurant`);
    expect(m.calls[2]!.url).toBe(`${BASE}/v1/elevation?locations=1%2C2%7C3%2C4&units=ft`);
  });

  it('refuses more than 100 elevation points without calling the API', async () => {
    const m = mockFetch(json(200, {}));
    const pts = Array.from({ length: 101 }, () => ({ latitude: 0, longitude: 0 }));
    await expect(client(m.fetch).elevation(pts)).rejects.toMatchObject({ code: 'invalid_request' });
    expect(m.calls).toHaveLength(0);
  });

  it('maps every resource to its method and path, unwrapping the envelope', async () => {
    const g = { id: 'g1', type: 'circle', tag: 'store s', externalId: 'a/1' };
    const m = mockFetch((c) => {
      if (c.method === 'DELETE') return new Response(null, { status: 204 });
      if (c.url.includes('/geofences/')) return json(200, { geofence: g });
      if (c.url.includes('/trips')) return json(201, { trip: { id: 't1' }, events: [{ id: 'e1' }] });
      if (c.url.includes('/fraud/block')) return json(200, { blocked: 2 });
      if (c.url.includes('/fraud/unblock')) return json(200, { unblocked: 1 });
      if (c.url.includes('/verification')) return json(200, { event: { id: 'e1', verification: 'accepted' } });
      return json(200, {});
    });
    const ms = client(m.fetch);
    expect(await ms.geofences.get('store s', 'a/1')).toEqual(g);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/geofences/store%20s/a%2F1`);
    await ms.geofences.upsert('stores', 'lisbon', { type: 'circle', radius: 100, center: { type: 'Point', coordinates: [-9.14, 38.71] } });
    expect(m.calls[1]!.method).toBe('PUT');
    expect(await ms.geofences.delete('stores', 'lisbon')).toBeUndefined();
    expect(m.calls[2]!.method).toBe('DELETE');
    expect(await ms.trips.create({ externalId: 'order-1', userId: 'u1' })).toEqual({ trip: { id: 't1' }, events: [{ id: 'e1' }] });
    await ms.trips.update('t1', { status: 'completed' });
    expect(m.calls[4]!.method).toBe('PATCH');
    expect(m.calls[4]!.url).toBe(`${BASE}/v1/trips/t1`);
    expect(await ms.fraud.block([{ userId: 'a' }, { userId: 'b', durationMs: 60_000 }])).toEqual({ blocked: 2 });
    expect(await ms.fraud.unblock(['a'])).toEqual({ unblocked: 1 });
    expect(m.calls[6]!.body).toEqual({ items: [{ userId: 'a' }] });
    expect((await ms.events.verify('e1', 'accepted')).verification).toBe('accepted');
    expect(m.calls[7]!.body).toEqual({ verification: 'accepted' });
    // Empty lists when the API omits the array.
    expect(await ms.users.list()).toEqual([]);
    expect(await ms.beacons.list({ tag: 'lobby' })).toEqual([]);
    expect(m.calls[9]!.url).toBe(`${BASE}/v1/beacons?tag=lobby`);
    await ms.users.search({ near: { latitude: 1, longitude: 2 }, radius: 100 });
    expect(m.calls[10]!.url).toBe(`${BASE}/v1/search/users?near=1%2C2&radius=100`);
    await ms.geofences.checkOne('stores', 'lisbon', { latitude: 1, longitude: 2 });
    expect(m.calls[11]!.url).toBe(`${BASE}/v1/geofences/stores/lisbon/check?coordinates=1%2C2`);
  });
});

describe('errors', () => {
  it('maps the API error body to MapSocketError', async () => {
    const m = mockFetch(apiError(403, 'secret_key_required', 'This endpoint needs a secret key'));
    const ms = new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch });
    const err = await ms.geofences.list().catch((e) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err).toMatchObject({ status: 403, code: 'secret_key_required', message: 'This endpoint needs a secret key' });
    expect(m.calls).toHaveLength(1);
  });

  it.each([
    [400, 'invalid_request'],
    [401, 'invalid_key'],
    [402, 'plan_limit'],
    [404, 'not_found'],
  ])('does not retry %i %s', async (status, code) => {
    const m = mockFetch(apiError(status, code));
    await expect(client(m.fetch).users.get('nobody')).rejects.toMatchObject({ status, code });
    expect(m.calls).toHaveLength(1);
  });

  it('falls back to a status-derived code for non-JSON errors', async () => {
    const m = mockFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));
    const err = await client(m.fetch, { maxRetries: 0 }).users.list().catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: 'server_error' });
  });

  it('turns a fetch failure into a network_error', async () => {
    const m = mockFetch(new TypeError('fetch failed'));
    const err = await client(m.fetch, { maxRetries: 0 }).users.list().catch((e) => e);
    expect(err).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('times out after timeoutMs', async () => {
    // A server that never answers: only the client's abort ends the request.
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const err = await new MapSocket({ secretKey: 'sk_live_example', fetch, timeoutMs: 50, maxRetries: 0 })
      .users.list()
      .catch((e) => e);
    expect(err).toMatchObject({ status: 0, code: 'timeout' });
  });
});

describe('retries', () => {
  it('retries 429 rate_limited after Retry-After seconds, then succeeds', async () => {
    vi.useFakeTimers();
    const m = mockFetch(apiError(429, 'rate_limited', 'Too many requests for this key. Retry in 2s.', { 'retry-after': '2' }), json(200, { users: [{ userId: 'u1' }] }));
    const p = client(m.fetch).users.list();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(m.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual([{ userId: 'u1' }]);
    expect(m.calls).toHaveLength(2);
  });

  it('reads the wait from the message when Retry-After is not readable (browser CORS)', async () => {
    vi.useFakeTimers();
    const m = mockFetch(apiError(429, 'rate_limited', 'Too many requests for this key. Retry in 3s.'), json(200, { users: [] }));
    const p = client(m.fetch).users.list();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(m.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(m.calls).toHaveLength(2);
  });

  it('exposes retryAfter and gives up after maxRetries (3) retries', async () => {
    vi.useFakeTimers();
    const m = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '1' }));
    const p = client(m.fetch).users.list().catch((e) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    const err = await p;
    expect(err).toMatchObject({ status: 429, code: 'rate_limited', retryAfter: 1 });
    expect(m.calls).toHaveLength(4);
  });

  it('never retries 429 monthly_quota_exceeded', async () => {
    const m = mockFetch(apiError(429, 'monthly_quota_exceeded'));
    await expect(client(m.fetch).users.list()).rejects.toMatchObject({ code: 'monthly_quota_exceeded' });
    expect(m.calls).toHaveLength(1);
  });

  it('retries 502/503/504 and network errors with exponential backoff', async () => {
    vi.useFakeTimers();
    const m = mockFetch(
      apiError(503, 'unavailable'),
      new TypeError('fetch failed'),
      apiError(504, 'gateway_timeout'),
      json(200, { users: [] }),
    );
    const p = client(m.fetch).users.list();
    // Backoff caps: 500 ms, 1 s, 2 s (each with jitter in [cap/2, cap]).
    await vi.advanceTimersByTimeAsync(3_500);
    await expect(p).resolves.toEqual([]);
    expect(m.calls).toHaveLength(4);
  });

  it('does not wait out a Retry-After longer than a minute', async () => {
    const m = mockFetch(apiError(429, 'rate_limited', 'later', { 'retry-after': '3600' }));
    await expect(client(m.fetch).users.list()).rejects.toMatchObject({ retryAfter: 3600 });
    expect(m.calls).toHaveLength(1);
  });
});
