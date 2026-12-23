import { describe, expect, it } from 'vitest';
import { MapSocket, MapSocketError } from '../src/index.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch']) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries: 2 });
}

const feature = (id: string | number) => ({
  type: 'Feature' as const,
  id,
  geometry: { type: 'Point', coordinates: [2.35, 48.86] },
  properties: { status: 'open' },
});

describe('datasets', () => {
  it('creates, reads, renames and deletes datasets and columns', async () => {
    const dataset = { id: 'd1', name: 'stores', columns: [{ name: 'status', type: 'text' }] };
    const m = mockFetch(json(201, { dataset }), json(200, { datasets: [dataset] }), json(200, { dataset }), new Response(null, { status: 204 }));
    const ds = client(m.fetch).datasets;
    expect(await ds.create({ name: 'stores', geometryType: 'Point', columns: [{ name: 'status', type: 'text' }] })).toEqual(dataset);
    expect(await ds.list()).toEqual([dataset]);
    await ds.addColumn('stores', { name: 'rating', type: 'number' });
    await ds.delete('stores');
    expect(m.calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual([
      'POST /v1/datasets',
      'GET /v1/datasets',
      'POST /v1/datasets/stores/columns',
      'DELETE /v1/datasets/stores',
    ]);
    expect(m.calls[2]!.body).toEqual({ name: 'rating', type: 'number' });
  });

  it('pages features with bbox and cursor, and iterates every page', async () => {
    const m = mockFetch(
      json(200, { type: 'FeatureCollection', features: [feature('a')], nextCursor: '1' }),
      json(200, { type: 'FeatureCollection', features: [feature('b')], nextCursor: null }),
    );
    const ids: (string | number)[] = [];
    for await (const f of client(m.fetch).datasets.features('stores', { bbox: [2, 48, 5, 49], limit: 1 })) ids.push(f.id);
    expect(ids).toEqual(['a', 'b']);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/datasets/stores/features?bbox=2%2C48%2C5%2C49&limit=1`);
    expect(m.calls[1]!.url).toBe(`${BASE}/v1/datasets/stores/features?bbox=2%2C48%2C5%2C49&limit=1&cursor=1`);
  });

  it('puts, gets and deletes one feature by id, escaped', async () => {
    const m = mockFetch(json(201, feature('a/b')), json(200, feature(17)), new Response(null, { status: 204 }));
    const ds = client(m.fetch).datasets;
    await ds.putFeature('stores', 'a/b', { geometry: feature('x').geometry, properties: { status: 'open' } });
    await ds.getFeature('stores', 17);
    await ds.deleteFeature('stores', 17);
    expect(m.calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual([
      'PUT /v1/datasets/stores/features/a%2Fb',
      'GET /v1/datasets/stores/features/17',
      'DELETE /v1/datasets/stores/features/17',
    ]);
    expect(m.calls[0]!.body).toEqual({ type: 'Feature', geometry: feature('x').geometry, properties: { status: 'open' } });
  });

  it('writes a batch of upserts and deletes, adding type: Feature', async () => {
    const m = mockFetch(json(200, { inserted: 1, updated: 0, deleted: 1 }));
    const { type: _type, ...bare } = feature('a');
    const r = await client(m.fetch).datasets.writeFeatures('stores', { upsert: [bare], delete: [9] });
    expect(r).toEqual({ inserted: 1, updated: 0, deleted: 1 });
    expect(m.calls[0]!.body).toEqual({ upsert: [feature('a')], delete: [9] });
  });

  it('imports a file as the raw body, with its options in the query, and never retries it', async () => {
    const queued = { id: 'i1', dataset: 'stores', status: 'queued' };
    const m = mockFetch(json(202, { import: queued }));
    const csv = 'name,lat,lon\nstore-30,43.29,5.36\n';
    const r = await client(m.fetch).datasets.import('stores', csv, { filename: 'shops.csv', mode: 'upsert', idProperty: 'name' });
    expect(r).toEqual(queued);
    const call = m.calls[0]!;
    expect(call.url).toBe(`${BASE}/v1/datasets/stores/import?filename=shops.csv&mode=upsert&idProperty=name`);
    expect(call.headers['Content-Type']).toBe('application/octet-stream');
    expect(call.body).toBe(csv);

    const busy = mockFetch(apiError(503, 'unavailable'));
    await expect(client(busy.fetch).datasets.import('stores', csv, { filename: 'shops.csv' })).rejects.toBeInstanceOf(MapSocketError);
    expect(busy.calls).toHaveLength(1);
  });

  it('refuses . and .. in paths, which URLs would resolve; deleteFeature sends them in a batch', async () => {
    const m = mockFetch(json(200, { inserted: 0, updated: 0, deleted: 1 }));
    const ds = client(m.fetch).datasets;
    for (const id of ['.', '..']) {
      await expect(ds.getFeature('stores', id)).rejects.toMatchObject({ code: 'invalid_request' });
      await expect(ds.putFeature('stores', id, { geometry: feature('x').geometry })).rejects.toMatchObject({ code: 'invalid_request' });
      await expect(ds.dropColumn('stores', id)).rejects.toMatchObject({ code: 'invalid_request' });
      await expect(ds.get(id)).rejects.toMatchObject({ code: 'invalid_request' });
    }
    await ds.deleteFeature('stores', '..');
    expect(m.calls).toHaveLength(1);
    expect(`${m.calls[0]!.method} ${m.calls[0]!.url}`).toBe(`POST ${BASE}/v1/datasets/stores/features`);
    expect(m.calls[0]!.body).toEqual({ delete: ['..'] });
  });

  it('creates are retried after 429 rate_limited only, not after a 5xx that may have come after the work', async () => {
    const dataset = { id: 'd1', name: 'stores' };
    const ok = mockFetch(apiError(429, 'rate_limited', 'Slow down', { 'retry-after': '0' }), json(201, { dataset }));
    expect(await client(ok.fetch).datasets.create({ name: 'stores' })).toEqual(dataset);
    expect(ok.calls).toHaveLength(2);
    const lost = mockFetch(apiError(503, 'unavailable'));
    await expect(client(lost.fetch).datasets.create({ name: 'stores' })).rejects.toMatchObject({ status: 503 });
    await expect(client(lost.fetch).datasets.addColumn('stores', { name: 'a', type: 'text' })).rejects.toBeInstanceOf(MapSocketError);
    expect(lost.calls).toHaveLength(2);
  });

  it('uploads and exports wait at least two minutes, or the client timeout if it is longer', async () => {
    const seen: number[] = [];
    const real = globalThis.setTimeout;
    const spy = (fn: () => void, ms?: number) => (seen.push(ms ?? 0), real(fn, ms));
    globalThis.setTimeout = spy as typeof setTimeout;
    try {
      const m = mockFetch(json(200, { type: 'FeatureCollection', features: [] }));
      await client(m.fetch).datasets.export('stores');
      await new MapSocket({ secretKey: 'sk_live_example', fetch: m.fetch, timeoutMs: 600_000 }).datasets.export('stores');
    } finally {
      globalThis.setTimeout = real;
    }
    expect(seen).toEqual([120_000, 600_000]);
  });

  it('the feature iterator stops on a page that repeats, and tolerates a page without features', async () => {
    const repeat = mockFetch(json(200, { type: 'FeatureCollection', features: [feature('a')], nextCursor: '1' }));
    const it = async () => {
      for await (const _ of client(repeat.fetch).datasets.features('stores')) void _;
    };
    await expect(it()).rejects.toMatchObject({ code: 'invalid_response' });
    expect(repeat.calls).toHaveLength(2);
    const empty = mockFetch(json(200, { type: 'FeatureCollection', nextCursor: null }));
    const got: unknown[] = [];
    for await (const f of client(empty.fetch).datasets.features('stores')) got.push(f);
    expect(got).toEqual([]);
  });

  it('plan limits come back as MapSocketError with the API code', async () => {
    const m = mockFetch(apiError(402, 'plan_limit', 'Your Starter plan includes 50,000 features per project. Upgrade for more.'));
    const err = await client(m.fetch).datasets.writeFeatures('stores', { upsert: [feature('a')] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect((err as MapSocketError).code).toBe('plan_limit');
    expect((err as MapSocketError).status).toBe(402);
  });
});
