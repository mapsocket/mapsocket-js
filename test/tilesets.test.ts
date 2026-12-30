import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapSocket, MapSocketError, type TileBuild, type Tileset } from '../src/index.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch'], maxRetries = 2) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries });
}

afterEach(() => {
  vi.useRealTimers();
});

const tileset: Tileset = {
  id: 'src_1',
  name: 'stores',
  minZoom: 0,
  maxZoom: 14,
  layers: [
    {
      dataset: 'stores',
      properties: ['status', 'external_id'],
      allProperties: true,
      minZoom: null,
      maxZoom: null,
      simplifyTolerance: null,
      derivedPoints: [],
    },
  ],
  layerNames: ['stores'],
  attribution: null,
  description: null,
  status: 'live',
  statusMessage: null,
  tileJsonUrl: 'https://tiles.mapsocket.com/t/u/p/stores.json',
  tileUrl: 'https://tiles.mapsocket.com/t/u/p/stores/{z}/{x}/{y}.pbf',
  eventsUrl: 'https://tiles.mapsocket.com/t/u/p/stores/events',
  tilesStatus: 'live',
  tilesStatusReason: null,
  tilesQuarantinedUntil: null,
  lastUpdateAt: null,
  createdAt: '2026-12-25T10:00:00.000Z',
};

describe('tilesets', () => {
  it('lists, gets, updates, deploys and deletes by name, unwrapping the envelope', async () => {
    const m = mockFetch(
      json(200, { tilesets: [tileset] }),
      json(200, { tileset }),
      json(200, { tileset: { ...tileset, maxZoom: 16 } }),
      json(200, { tileset }),
      new Response(null, { status: 204 }),
    );
    const ts = client(m.fetch).tilesets;
    expect(await ts.list()).toEqual([tileset]);
    expect(await ts.get('stores')).toEqual(tileset);
    expect((await ts.update('stores', { maxZoom: 16, attribution: null })).maxZoom).toBe(16);
    expect(await ts.deploy('stores')).toEqual(tileset);
    expect(await ts.delete('stores')).toBeUndefined();
    expect(m.calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual([
      'GET /v1/tilesets',
      'GET /v1/tilesets/stores',
      'PATCH /v1/tilesets/stores',
      'POST /v1/tilesets/stores/deploy',
      'DELETE /v1/tilesets/stores',
    ]);
    expect(m.calls[2]!.body).toEqual({ maxZoom: 16, attribution: null });
  });

  it('passes the tiles status through: quarantined with its reason and end, or null while not live', async () => {
    const held: Tileset = {
      ...tileset,
      tilesStatus: 'quarantined',
      tilesStatusReason: "The tile server crashed repeatedly while serving this tileset's tiles.",
      tilesQuarantinedUntil: '2026-12-27T12:00:00.000Z',
    };
    const draft: Tileset = { ...tileset, status: 'draft', tilesStatus: null };
    const m = mockFetch(json(200, { tileset: held }), json(200, { tileset: draft }));
    const ts = client(m.fetch).tilesets;
    const got = await ts.get('stores');
    expect([got.tilesStatus, got.tilesStatusReason, got.tilesQuarantinedUntil]).toEqual([
      'quarantined',
      held.tilesStatusReason,
      '2026-12-27T12:00:00.000Z',
    ]);
    expect((await ts.get('stores')).tilesStatus).toBeNull();
  });

  it('list tolerates a response without tilesets', async () => {
    const m = mockFetch(json(200, {}));
    expect(await client(m.fetch).tilesets.list()).toEqual([]);
  });

  it('creates (201) with the layers as given, and passes deployError through when the start failed', async () => {
    const input = {
      name: 'parks',
      layers: [{ dataset: 'parks', properties: ['name'], derivedPoints: ['point_on_surface' as const] }],
      attribution: '© City',
    };
    const ok = mockFetch(json(201, { tileset }));
    expect(await client(ok.fetch).tilesets.create(input)).toEqual({ tileset });
    expect(ok.calls[0]!.method).toBe('POST');
    expect(ok.calls[0]!.url).toBe(`${BASE}/v1/tilesets`);
    expect(ok.calls[0]!.body).toEqual(input);

    const deployError = { code: 'worker_unavailable', message: "Made, but its worker couldn't start yet. Deploy it again." };
    const failed = { ...tileset, status: 'failed', statusMessage: 'worker did not start' };
    const kept = mockFetch(json(201, { tileset: failed, deployError }));
    expect(await client(kept.fetch).tilesets.create(input)).toEqual({ tileset: failed, deployError });
  });

  it('create is retried after 429 rate_limited only, never after a 5xx (a second create would be a 409)', async () => {
    const ok = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '0' }), json(201, { tileset }));
    expect((await client(ok.fetch).tilesets.create({ name: 'stores', layers: [{ dataset: 'stores' }] })).tileset).toEqual(tileset);
    expect(ok.calls).toHaveLength(2);

    const lost = mockFetch(apiError(502, 'server_error'));
    await expect(client(lost.fetch).tilesets.create({ name: 'stores', layers: [{ dataset: 'stores' }] })).rejects.toMatchObject({
      status: 502,
    });
    expect(lost.calls).toHaveLength(1);

    const taken = mockFetch(apiError(409, 'conflict', 'A tileset named "stores" already exists'));
    await expect(client(taken.fetch).tilesets.create({ name: 'stores', layers: [{ dataset: 'stores' }] })).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
    });
  });

  it('update: 503 worker_unavailable (saved, not applied) is thrown at once, not retried', async () => {
    const m = mockFetch(
      apiError(503, 'worker_unavailable', "Saved, but the worker couldn't take the change yet (down). Deploy the tileset again."),
    );
    const err = await client(m.fetch).tilesets.update('stores', { layers: [{ dataset: 'stores' }] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err).toMatchObject({ status: 503, code: 'worker_unavailable' });
    expect(m.calls).toHaveLength(1);
  });

  it('update still retries a plain 503 from the edge', async () => {
    vi.useFakeTimers();
    const m = mockFetch(new Response('unavailable', { status: 503 }), json(200, { tileset }));
    const p = client(m.fetch).tilesets.update('stores', { minZoom: 2 });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(p).resolves.toEqual(tileset);
    expect(m.calls).toHaveLength(2);
  });

  it('builds, lists builds and cancels one, and turns pre-built tiles on with update', async () => {
    const build: TileBuild = {
      id: 'b1', reason: 'manual', status: 'queued', attempt: 0, step: null, rows: null, tiles: null, bytes: null,
      error: null, requestedAt: '2026-12-30T10:00:00.000Z', startedAt: null, finishedAt: null,
    };
    const built: Tileset = { ...tileset, tilesMode: 'built', build: { ...build, reason: 'first' }, builtAt: null, builtBytes: null };
    const m = mockFetch(
      json(200, { tileset: built }),
      json(202, { build }),
      json(200, { builds: [build] }),
      json(200, { build: { ...build, status: 'canceled' } }),
    );
    const ts = client(m.fetch).tilesets;
    expect((await ts.update('stores', { tiles: 'built' })).tilesMode).toBe('built');
    expect(await ts.build('stores')).toEqual(build);
    expect(await ts.listBuilds('stores')).toEqual([build]);
    expect((await ts.cancelBuild('stores', 'b1')).status).toBe('canceled');
    expect(m.calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual([
      'PATCH /v1/tilesets/stores',
      'POST /v1/tilesets/stores/build',
      'GET /v1/tilesets/stores/builds',
      'DELETE /v1/tilesets/stores/builds/b1',
    ]);
    expect(m.calls[0]!.body).toEqual({ tiles: 'built' });
  });

  it('listBuilds tolerates a response without builds; build_backoff and not_built are never retried', async () => {
    const m = mockFetch(
      json(200, {}),
      apiError(429, 'build_backoff', 'Two builds failed in a row.', { 'Retry-After': '3600' }),
      apiError(400, 'not_built', 'Pre-built tiles are off.'),
    );
    const ts = client(m.fetch).tilesets;
    expect(await ts.listBuilds('stores')).toEqual([]);
    await expect(ts.build('stores')).rejects.toMatchObject({ status: 429, code: 'build_backoff', retryAfter: 3600 });
    await expect(ts.build('stores')).rejects.toMatchObject({ status: 400, code: 'not_built' });
    expect(m.calls).toHaveLength(3);
  });

  it('build is retried only after 429 rate_limited', async () => {
    vi.useFakeTimers();
    const build = { id: 'b1', status: 'queued' };
    const down = mockFetch(new Response('unavailable', { status: 503 }), json(202, { build }));
    await expect(client(down.fetch).tilesets.build('stores')).rejects.toMatchObject({ status: 503 });
    expect(down.calls).toHaveLength(1);
    const limited = mockFetch(apiError(429, 'rate_limited', 'Slow down', { 'Retry-After': '0' }), json(202, { build }));
    const p = client(limited.fetch).tilesets.build('stores');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(p).resolves.toEqual(build);
    expect(limited.calls).toHaveLength(2);
  });

  it('refuses . and .. as names, and reports the API codes', async () => {
    const m = mockFetch(apiError(400, 'dashboard_only', '"own" reads your own database.'), apiError(402, 'plan_limit', 'Upgrade'));
    const ts = client(m.fetch).tilesets;
    await expect(ts.get('..')).rejects.toMatchObject({ code: 'invalid_request' });
    expect(m.calls).toHaveLength(0);
    await expect(ts.get('own')).rejects.toMatchObject({ status: 400, code: 'dashboard_only' });
    await expect(ts.create({ name: 'x1', layers: [{ dataset: 'a' }] })).rejects.toMatchObject({ status: 402, code: 'plan_limit' });
  });
});
