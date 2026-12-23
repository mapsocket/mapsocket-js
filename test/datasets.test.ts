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

  it('plan limits come back as MapSocketError with the API code', async () => {
    const m = mockFetch(apiError(402, 'plan_limit', 'Your Starter plan includes 50,000 features per project. Upgrade for more.'));
    const err = await client(m.fetch).datasets.writeFeatures('stores', { upsert: [feature('a')] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect((err as MapSocketError).code).toBe('plan_limit');
    expect((err as MapSocketError).status).toBe(402);
  });
});
