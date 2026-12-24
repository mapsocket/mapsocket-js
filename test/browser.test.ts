import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MapSocketBrowser,
  MAX_QUEUE,
  resolveTrackingOptions,
  type GeolocationLike,
  type StorageLike,
  type TrackInput,
} from '../src/browser.js';
import { apiError, json, mockFetch } from './helpers.js';

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function position(
  latitude: number,
  longitude: number,
  opts: { accuracy?: number; timestamp?: number; speed?: number | null; heading?: number | null } = {},
) {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: opts.accuracy ?? 10,
      altitude: null,
      altitudeAccuracy: null,
      heading: opts.heading ?? null,
      speed: opts.speed ?? null,
    },
    timestamp: opts.timestamp ?? Date.now(),
  } as unknown as GeolocationPosition;
}

/** A geolocation whose next getCurrentPosition fix is set by the test, and whose watch callback it can drive. */
function fakeGeolocation() {
  let next: GeolocationPosition | { code: number; message: string } = position(38.7, -9.1);
  let watcher: PositionCallback | null = null;
  const geo = {
    setNext(p: typeof next) {
      next = p;
    },
    emit(p: GeolocationPosition) {
      watcher?.(p);
    },
    getCurrentPosition: vi.fn((ok: PositionCallback, fail?: PositionErrorCallback | null) => {
      if ('coords' in next) ok(next);
      else fail?.(next as GeolocationPositionError);
    }),
    watchPosition: vi.fn((ok: PositionCallback) => {
      watcher = ok;
      return 7;
    }),
    clearWatch: vi.fn(() => {
      watcher = null;
    }),
  };
  return geo satisfies GeolocationLike;
}

const okTrack = (events: unknown[] = []) => json(200, { user: { userId: 'u1' }, events, geofences: [] });
const flush = () => new Promise((r) => setTimeout(r, 0));

let storage: ReturnType<typeof memoryStorage>;
let geo: ReturnType<typeof fakeGeolocation>;

beforeEach(() => {
  storage = memoryStorage();
  geo = fakeGeolocation();
});
afterEach(() => vi.restoreAllMocks());

function tracker(fetch: ReturnType<typeof mockFetch>['fetch']) {
  const t = new MapSocketBrowser();
  t.initialize('pk_live_example', { fetch, storage, geolocation: geo, maxRetries: 0, logLevel: 'none' });
  return t;
}

describe('initialize', () => {
  it('refuses a secret key with the shared message', () => {
    const t = new MapSocketBrowser();
    expect(() => t.initialize('sk_live_example', { storage, geolocation: geo })).toThrow(
      'Secret keys must never ship in apps; use a publishable key (pk_live_…)',
    );
    expect(() => t.initialize('sk_live_example')).toThrowError(expect.objectContaining({ code: 'secret_key_not_allowed' }));
  });

  it('refuses anything that is not a publishable key', () => {
    expect(() => new MapSocketBrowser().initialize('nope', { storage })).toThrow(/publishable key/);
  });

  it('requires initialize and a userId before tracking', async () => {
    const t = new MapSocketBrowser();
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'not_initialized' });
    const m = mockFetch(okTrack());
    const t2 = tracker(m.fetch);
    await expect(t2.trackOnce()).rejects.toMatchObject({ code: 'missing_user_id' });
    expect(() => t2.startTracking()).toThrow(/setUserId/);
  });
});

describe('trackOnce', () => {
  it('sends one fix with the publishable key, device fields and the fix time; emits events', async () => {
    const events = [{ id: 'e1', type: 'user.entered_geofence', userId: 'u1', createdAt: 'x' }];
    const m = mockFetch(okTrack(events));
    const t = tracker(m.fetch);
    t.setUserId('u1');
    t.setDescription('Courier 7');
    t.setMetadata({ shift: 'am' });
    const onEvents = vi.fn();
    const onLocation = vi.fn();
    t.on('events', onEvents);
    t.on('location', onLocation);
    const ts = Date.now() - 5_000;
    geo.setNext(position(38.71, -9.14, { accuracy: 12, timestamp: ts, speed: 0 }));

    const res = await t.trackOnce();

    expect(res.events).toHaveLength(1);
    const call = m.calls[0]!;
    expect(call.url).toBe('https://api.mapsocket.com/v1/track');
    expect(call.headers.Authorization).toBe('pk_live_example');
    expect(call.body).toMatchObject({
      userId: 'u1',
      latitude: 38.71,
      longitude: -9.14,
      accuracy: 12,
      stopped: true,
      deviceType: 'Web',
      description: 'Courier 7',
      metadata: { shift: 'am' },
      recordedAt: new Date(ts).toISOString(),
    });
    expect(typeof (call.body as TrackInput).deviceId).toBe('string');
    expect(onEvents).toHaveBeenCalledWith(events, res);
    expect(onLocation).toHaveBeenCalledWith(expect.objectContaining({ latitude: 38.71, stopped: true }));
  });

  it('sends speed, course and navigator.webdriver when the browser knows them', async () => {
    const m = mockFetch(okTrack());
    const t = tracker(m.fetch);
    t.setUserId('u1');
    vi.stubGlobal('navigator', { webdriver: true });
    try {
      geo.setNext(position(38.71, -9.14, { speed: 3.5, heading: 90 }));
      await t.trackOnce();
      expect(m.calls[0]!.body).toMatchObject({ speed: 3.5, course: 90, webdriver: true });

      // Unknown values are left out: null speed, NaN heading (stationary), no navigator.webdriver.
      vi.stubGlobal('navigator', {});
      geo.setNext(position(38.71, -9.14, { speed: null, heading: Number.NaN }));
      await t.trackOnce();
      const body = m.calls[1]!.body as TrackInput;
      expect(body).not.toHaveProperty('speed');
      expect(body).not.toHaveProperty('course');
      expect(body).not.toHaveProperty('webdriver');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sends the browser's time zone when Intl reports a usable one", async () => {
    const m = mockFetch(okTrack());
    const t = tracker(m.fetch);
    t.setUserId('u1');
    const zone = (timeZone: unknown) =>
      ({ resolvedOptions: () => ({ timeZone }) }) as unknown as Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      spy.mockImplementation(() => zone('Asia/Karachi'));
      await t.trackOnce();
      expect(m.calls[0]!.body).toMatchObject({ timeZone: 'Asia/Karachi' });

      // Left out when the engine can't tell, the name is too long for the API, or Intl throws.
      for (const bad of [undefined, '', 'Etc/Unknown', 'X'.repeat(65)]) {
        spy.mockImplementation(() => zone(bad));
        await t.trackOnce();
        expect(m.calls.at(-1)!.body).not.toHaveProperty('timeZone');
      }
      spy.mockImplementation(() => {
        throw new RangeError('no Intl');
      });
      await t.trackOnce();
      expect(m.calls.at(-1)!.body).not.toHaveProperty('timeZone');
    } finally {
      spy.mockRestore();
    }
  });

  it('persists the userId across instances', () => {
    tracker(mockFetch(okTrack()).fetch).setUserId('u9');
    expect(tracker(mockFetch(okTrack()).fetch).getUserId()).toBe('u9');
  });

  it('skips fixes older than 2 minutes or less accurate than 1000 m', async () => {
    const m = mockFetch(okTrack());
    const t = tracker(m.fetch);
    t.setUserId('u1');
    const onError = vi.fn();
    t.on('error', onError);
    geo.setNext(position(1, 2, { timestamp: Date.now() - 121_000 }));
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'location_unusable' });
    geo.setNext(position(1, 2, { accuracy: 1500 }));
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'location_unusable' });
    expect(m.calls).toHaveLength(0);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('reports a denied permission', async () => {
    const t = tracker(mockFetch(okTrack()).fetch);
    t.setUserId('u1');
    geo.setNext({ code: 1, message: 'User denied Geolocation' });
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'location_permission_denied' });
  });

  it('does not queue a fix the API rejects (4xx)', async () => {
    const m = mockFetch(apiError(400, 'invalid_request', 'bad'));
    const t = tracker(m.fetch);
    t.setUserId('u1');
    await expect(t.trackOnce()).rejects.toMatchObject({ status: 400 });
    expect(t.queueLength()).toBe(0);
  });
});

describe('offline queue', () => {
  it('queues failed track calls in storage and replays them in order with their original recordedAt', async () => {
    let online = false;
    const m = mockFetch(() => (online ? okTrack() : new TypeError('Failed to fetch')));
    const t = tracker(m.fetch);
    t.setUserId('u1');

    const t1 = Date.now() - 60_000;
    const t2 = Date.now() - 30_000;
    geo.setNext(position(1, 1, { timestamp: t1 }));
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'network_error' });
    geo.setNext(position(2, 2, { timestamp: t2 }));
    await expect(t.trackOnce()).rejects.toMatchObject({ code: 'network_error' });
    expect(t.queueLength()).toBe(2);
    expect(JSON.parse(storage.map.get('mapsocket.queue')!).map((q: TrackInput) => q.recordedAt)).toEqual([
      new Date(t1).toISOString(),
      new Date(t2).toISOString(),
    ]);

    online = true;
    const t3 = Date.now();
    geo.setNext(position(3, 3, { timestamp: t3 }));
    await t.trackOnce();

    const sent = m.calls.slice(-3).map((c) => c.body as TrackInput);
    expect(sent.map((b) => b.latitude)).toEqual([1, 2, 3]);
    expect(sent.map((b) => b.recordedAt)).toEqual([t1, t2, t3].map((x) => new Date(x).toISOString()));
    expect(t.queueLength()).toBe(0);
  });

  it('replays the queue left from a previous page load on initialize', async () => {
    const queued: TrackInput[] = [
      { userId: 'u1', latitude: 1, longitude: 1, recordedAt: '2026-12-01T10:00:00.000Z' },
      { userId: 'u1', latitude: 2, longitude: 2, recordedAt: '2026-12-01T10:01:00.000Z' },
    ];
    storage.setItem('mapsocket.queue', JSON.stringify(queued));
    const m = mockFetch(okTrack());
    const t = tracker(m.fetch);
    await t.flushQueue();
    expect(m.calls.map((c) => (c.body as TrackInput).recordedAt)).toEqual(queued.map((q) => q.recordedAt));
    expect(t.queueLength()).toBe(0);
  });

  it(`keeps at most ${MAX_QUEUE} entries, dropping the oldest`, async () => {
    const m = mockFetch(new TypeError('offline'));
    const t = tracker(m.fetch);
    t.setUserId('u1');
    const base = Date.now() - 100_000;
    for (let i = 0; i < MAX_QUEUE + 5; i++) {
      geo.setNext(position(i, 0, { timestamp: base + i }));
      await t.trackOnce().catch(() => undefined);
    }
    const q = JSON.parse(storage.map.get('mapsocket.queue')!) as TrackInput[];
    expect(q).toHaveLength(MAX_QUEUE);
    expect(q[0]!.latitude).toBe(5);
    expect(q.at(-1)!.latitude).toBe(MAX_QUEUE + 4);
  });

  it('drops a queued entry the API rejects and continues', async () => {
    storage.setItem(
      'mapsocket.queue',
      JSON.stringify([
        { userId: 'u1', latitude: 1, longitude: 1, recordedAt: 'a' },
        { userId: 'u1', latitude: 2, longitude: 2, recordedAt: 'b' },
      ]),
    );
    const m = mockFetch(apiError(400, 'invalid_request'), okTrack());
    const t = tracker(m.fetch);
    await expect(t.flushQueue()).resolves.toBe(true);
    expect(m.calls).toHaveLength(2);
    expect(t.queueLength()).toBe(0);
  });
});

describe('startTracking', () => {
  it('resolves presets and custom options', () => {
    expect(resolveTrackingOptions('efficient')).toMatchObject({ desiredIntervalSeconds: 900, desiredAccuracy: 'low' });
    expect(resolveTrackingOptions('continuous')).toMatchObject({ desiredIntervalSeconds: 30, stopWhenStationary: false });
    expect(resolveTrackingOptions({ preset: 'responsive', distanceFilterMeters: 20 })).toMatchObject({
      desiredIntervalSeconds: 150,
      distanceFilterMeters: 20,
    });
    expect(() => resolveTrackingOptions({ preset: 'turbo' as never })).toThrow(/Unknown tracking preset/);
  });

  it('watches the position, throttles by interval and distance, sends stopped once when stationary', async () => {
    const m = mockFetch(okTrack());
    const t = tracker(m.fetch);
    t.setUserId('u1');
    t.startTracking({ preset: 'responsive', desiredIntervalSeconds: 60, distanceFilterMeters: 100 });
    expect(t.isTracking()).toBe(true);
    expect(geo.watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: false }));

    const t0 = Date.now() - 100_000;
    geo.emit(position(38.7, -9.1, { timestamp: t0 })); // first fix: sent
    geo.emit(position(38.71, -9.1, { timestamp: t0 + 10_000 })); // too soon
    geo.emit(position(38.71, -9.1, { timestamp: t0 + 61_000 })); // ~1.1 km later: sent, moving
    geo.emit(position(38.72, -9.1, { timestamp: t0 + 90_000 })); // 29 s after the last send: too soon
    await flush();
    await flush();
    const bodies = m.calls.map((c) => c.body as TrackInput);
    expect(bodies).toHaveLength(2);
    expect(bodies.map((b) => b.stopped)).toEqual([false, false]);

    // Stationary: one stopped=true, then nothing until the user moves.
    const now = Date.now();
    const t2 = new MapSocketBrowser();
    const m2 = mockFetch(okTrack());
    t2.initialize('pk_live_example', { fetch: m2.fetch, storage, geolocation: geo, maxRetries: 0, logLevel: 'none' });
    t2.startTracking({ preset: 'responsive', desiredIntervalSeconds: 5 });
    geo.emit(position(10, 10, { timestamp: now - 30_000 }));
    geo.emit(position(10.0001, 10, { timestamp: now - 20_000 }));
    geo.emit(position(10.0001, 10, { timestamp: now - 10_000 }));
    geo.emit(position(10.01, 10, { timestamp: now }));
    await flush();
    await flush();
    await flush();
    expect(m2.calls.map((c) => (c.body as TrackInput).stopped)).toEqual([false, true, false]);
  });

  it('persists the tracking flag, resumes on initialize, and stops', () => {
    const t = tracker(mockFetch(okTrack()).fetch);
    t.setUserId('u1');
    t.startTracking('continuous');
    expect(storage.map.has('mapsocket.tracking')).toBe(true);

    const reloaded = tracker(mockFetch(okTrack()).fetch);
    expect(reloaded.isTracking()).toBe(true);
    expect(geo.watchPosition).toHaveBeenLastCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true }));

    reloaded.stopTracking();
    expect(reloaded.isTracking()).toBe(false);
    expect(geo.clearWatch).toHaveBeenCalledWith(7);
    expect(storage.map.has('mapsocket.tracking')).toBe(false);
  });

  it('on() returns an unsubscribe function', async () => {
    const m = mockFetch(okTrack([{ id: 'e1', type: 'user.exited_geofence', userId: 'u1', createdAt: 'x' }]));
    const t = tracker(m.fetch);
    t.setUserId('u1');
    const l = vi.fn();
    const off = t.on('events', l);
    await t.trackOnce();
    off();
    await t.trackOnce();
    expect(l).toHaveBeenCalledTimes(1);
  });
});

describe('other publishable-key calls', () => {
  it('getContext, getElevation, startTrip use the current user', async () => {
    const m = mockFetch((c) => {
      if (c.url.includes('/trips')) return json(201, { trip: { id: 't1', userId: 'u1' }, events: [] });
      if (c.url.includes('/elevation')) return json(200, { units: 'm', elevations: [{ latitude: 1, longitude: 2, elevation: 5 }] });
      return json(200, { geofences: [], place: null, country: null, state: null });
    });
    const t = tracker(m.fetch);
    t.setUserId('u1');
    await t.getContext(38.7, -9.1);
    expect(m.calls[0]!.url).toBe('https://api.mapsocket.com/v1/context?coordinates=38.7%2C-9.1');
    expect((await t.getElevation([{ latitude: 1, longitude: 2 }])).elevations[0]!.elevation).toBe(5);
    await t.startTrip({ externalId: 'order-1', destinationGeofenceTag: 'stores', destinationGeofenceExternalId: 'lisbon' });
    expect(m.calls[2]!.body).toMatchObject({ externalId: 'order-1', userId: 'u1' });
  });
});
