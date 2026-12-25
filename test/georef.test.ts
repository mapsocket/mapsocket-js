import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapSocket, MapSocketError } from '../src/index.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';
const ID = '6f1c2a4e-1f3b-4c55-9d2e-7a8b9c0d1e2f';

function client(fetch: ReturnType<typeof mockFetch>['fetch'], extra: Record<string, unknown> = {}) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries: 2, ...extra });
}

afterEach(() => {
  vi.useRealTimers();
});

const map = {
  id: ID,
  projectId: 'p1',
  name: 'Old town',
  status: 'draft',
  statusMessage: null,
  width: 4000,
  height: 3000,
  imageUrl: `${BASE}/v1/georef/maps/${ID}/image`,
  previewScale: 1,
  gcps: [],
  transform: 'polynomial1',
  resampling: 'bilinear',
  cropPixels: null,
  fit: { transform: 'polynomial1', ok: false, needed: 3, residuals: [], rmse: null },
  bounds: null,
  minZoom: null,
  maxZoom: null,
  tileJsonUrl: null,
  tileUrl: null,
  downloadUrl: null,
  publishedAt: null,
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z',
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('georef', () => {
  it('lists, gets, updates and deletes maps', async () => {
    const gcps = [
      { id: 'a', pixel: [10, 20] as [number, number], lngLat: [-9.14, 38.71] as [number, number] },
      { id: 'b', pixel: [3000, 40] as [number, number], lngLat: [-9.13, 38.71] as [number, number], enabled: false },
    ];
    const m = mockFetch(
      json(200, { maps: [map] }),
      json(200, { map }),
      json(200, { map: { ...map, transform: 'tps' } }),
      new Response(null, { status: 204 }),
    );
    const g = client(m.fetch).georef;
    expect(await g.list()).toEqual([map]);
    expect(await g.get(ID)).toEqual(map);
    const patch = { gcps, transform: 'tps' as const, resampling: 'cubic' as const, cropPixels: null, name: 'Old town' };
    expect((await g.update(ID, patch)).transform).toBe('tps');
    expect(await g.delete(ID)).toBeUndefined();
    expect(m.calls.map((c) => `${c.method} ${c.url.replace(BASE, '')}`)).toEqual([
      'GET /v1/georef/maps',
      `GET /v1/georef/maps/${ID}`,
      `PATCH /v1/georef/maps/${ID}`,
      `DELETE /v1/georef/maps/${ID}`,
    ]);
    expect(m.calls[2]!.body).toEqual(patch);
  });

  it('uploads bytes as multipart/form-data: file (with a file name) and name, no JSON content type', async () => {
    const m = mockFetch(json(201, { map }));
    expect(await client(m.fetch).georef.upload(PNG, { name: 'Old town', filename: 'scan.png' })).toEqual(map);
    const call = m.calls[0]!;
    expect(`${call.method} ${call.url}`).toBe(`POST ${BASE}/v1/georef/maps`);
    expect(call.headers['Content-Type']).toBeUndefined();
    expect(call.body).toBeInstanceOf(FormData);
    const form = call.body as FormData;
    expect(form.get('name')).toBe('Old town');
    const file = form.get('file') as File;
    expect(file.name).toBe('scan.png');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);

    // The request as it goes on the wire: fetch adds the boundary.
    const wire = new Request('https://example.test', { method: 'POST', body: form });
    expect(wire.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/);
  });

  it("uses a File's own name, else image, and leaves name out unless given", async () => {
    const m = mockFetch(json(201, { map }));
    const g = client(m.fetch).georef;
    await g.upload(new File([PNG], 'plan.png', { type: 'image/png' }));
    await g.upload(PNG.buffer);
    await g.upload(new Blob([PNG]));
    const forms = m.calls.map((c) => c.body as FormData);
    expect(forms.map((f) => (f.get('file') as File).name)).toEqual(['plan.png', 'image', 'image']);
    expect(forms.map((f) => f.has('name'))).toEqual([false, false, false]);
  });

  it('streams a ReadableStream upload as multipart without buffering it, and never retries it', async () => {
    const chunks = [PNG.slice(0, 4), PNG.slice(4)];
    const stream = () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(ch);
          c.close();
        },
      });
    let seen: { contentType: string | undefined; bytes: Uint8Array; duplex: unknown } | undefined;
    const fetch = vi.fn(async (_url: string, init: RequestInit = {}) => {
      const headers = init.headers as Record<string, string>;
      seen = {
        contentType: headers['Content-Type'],
        bytes: new Uint8Array(await new Response(init.body as ReadableStream).arrayBuffer()),
        duplex: (init as { duplex?: unknown }).duplex,
      };
      return json(201, { map });
    });
    const ms = new MapSocket({ secretKey: 'sk_live_example', fetch });
    expect(await ms.georef.upload(stream(), { name: 'Old "town"', filename: 'a"b.png' })).toEqual(map);
    expect(seen!.duplex).toBe('half');
    const boundary = /^multipart\/form-data; boundary=(.+)$/.exec(seen!.contentType ?? '')?.[1];
    expect(boundary).toMatch(/^----mapsocket[0-9a-f]{24}$/);
    const text = new TextDecoder('latin1').decode(seen!.bytes);
    expect(text.startsWith(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nOld "town"\r\n`)).toBe(true);
    expect(text).toContain(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a%22b.png"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    );
    expect(text.endsWith(`\r\n--${boundary}--\r\n`)).toBe(true);
    // It parses back as a form, the image's bytes intact.
    const form = await new Response(seen!.bytes as BodyInit, { headers: { 'content-type': seen!.contentType! } }).formData();
    expect(form.get('name')).toBe('Old "town"');
    expect(new Uint8Array(await (form.get('file') as File).arrayBuffer())).toEqual(PNG);

    // A stream can't be sent twice: not even a 429 is retried.
    const limited = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '0' }), json(201, { map }));
    await expect(client(limited.fetch).georef.upload(stream())).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
    expect(limited.calls).toHaveLength(1);
  });

  it('a streamed upload refused before it was read (402, network error) cancels and unlocks the source stream', async () => {
    for (const reply of [apiError(402, 'plan_limit', 'Upgrade'), new TypeError('fetch failed')]) {
      let cancelled: unknown = null;
      const source = new ReadableStream<Uint8Array>({
        pull(c) {
          c.enqueue(PNG);
        },
        cancel(reason) {
          cancelled = reason ?? 'cancelled';
        },
      });
      // The API answers from the headers without reading the body.
      const m = mockFetch(reply);
      await expect(client(m.fetch).georef.upload(source)).rejects.toBeInstanceOf(MapSocketError);
      expect(cancelled).not.toBeNull();
      expect(source.locked).toBe(false);
    }
  });

  it('upload: retried after 429 rate_limited only; 503 busy, 413 and 402 come back as they are', async () => {
    const ok = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '0' }), json(201, { map }));
    expect(await client(ok.fetch).georef.upload(PNG)).toEqual(map);
    expect(ok.calls).toHaveLength(2);
    expect(ok.calls[1]!.body).toBeInstanceOf(FormData);

    for (const [status, code] of [
      [503, 'busy'],
      [413, 'payload_too_large'],
      [402, 'plan_limit'],
      [400, 'invalid_request'],
    ] as const) {
      const m = mockFetch(apiError(status, code));
      await expect(client(m.fetch).georef.upload(PNG)).rejects.toMatchObject({ status, code });
      expect(m.calls).toHaveLength(1);
    }
  });

  it('upload waits at least two minutes per attempt, or the client timeout or its own if longer', async () => {
    const seen: number[] = [];
    const real = globalThis.setTimeout;
    const spy = (fn: () => void, ms?: number) => (seen.push(ms ?? 0), real(fn, ms));
    globalThis.setTimeout = spy as typeof setTimeout;
    try {
      const m = mockFetch(json(201, { map }));
      await client(m.fetch).georef.upload(PNG);
      await client(m.fetch).georef.upload(PNG, { timeoutMs: 900_000 });
      await client(m.fetch, { timeoutMs: 300_000 }).georef.upload(PNG);
    } finally {
      globalThis.setTimeout = real;
    }
    expect(seen).toEqual([120_000, 900_000, 300_000]);
  });

  it('publish answers 202 processing and is retried after 429 only', async () => {
    const processing = { ...map, status: 'processing', statusMessage: 'Queued' };
    const m = mockFetch(json(202, { map: processing }));
    expect(await client(m.fetch).georef.publish(ID)).toEqual(processing);
    expect(`${m.calls[0]!.method} ${m.calls[0]!.url}`).toBe(`POST ${BASE}/v1/georef/maps/${ID}/publish`);
    expect(m.calls[0]!.body).toBeUndefined();

    const lost = mockFetch(apiError(503, 'unavailable'));
    await expect(client(lost.fetch).georef.publish(ID)).rejects.toMatchObject({ status: 503 });
    expect(lost.calls).toHaveLength(1);

    const few = mockFetch(apiError(400, 'invalid_request', 'polynomial1 needs at least 3 enabled points'));
    await expect(client(few.fetch).georef.publish(ID)).rejects.toMatchObject({ status: 400 });
  });

  it('downloads the GeoTIFF as a binary response: bytes, type, length and file name', async () => {
    const tiff = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 1, 2, 3, 4]);
    const m = mockFetch(
      new Response(tiff, {
        status: 200,
        headers: {
          'content-type': 'image/tiff',
          'content-length': String(tiff.length),
          'content-disposition': 'attachment; filename="Old_town.tif"',
        },
      }),
    );
    const file = await client(m.fetch).georef.download(ID);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/georef/maps/${ID}/download`);
    expect(m.calls[0]!.headers.Accept).toBe('*/*');
    expect(file.contentType).toBe('image/tiff');
    expect(file.contentLength).toBe(8);
    expect(file.filename).toBe('Old_town.tif');
    expect(file.response.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(tiff);
  });

  it('streams the preview image through body', async () => {
    const m = mockFetch(new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }));
    const file = await client(m.fetch).georef.image(ID);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/georef/maps/${ID}/image`);
    expect(file.contentType).toBe('image/png');
    expect(file.filename).toBeNull();
    const reader = file.body!.getReader();
    const parts: number[] = [];
    for (let r = await reader.read(); !r.done; r = await reader.read()) parts.push(...r.value);
    expect(new Uint8Array(parts)).toEqual(PNG);
  });

  it('download before publishing: 404 not_published as a MapSocketError, not retried', async () => {
    const m = mockFetch(apiError(404, 'not_published', 'Publish the map first.'));
    const err = await client(m.fetch).georef.download(ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err).toMatchObject({ status: 404, code: 'not_published', message: 'Publish the map first.' });
    expect(m.calls).toHaveLength(1);
  });

  it('download retries a 503 before the file, then returns it', async () => {
    vi.useFakeTimers();
    const m = mockFetch(apiError(503, 'unavailable'), new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }));
    const p = client(m.fetch).georef.image(ID);
    await vi.advanceTimersByTimeAsync(1_000);
    const file = await p;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
    expect(m.calls).toHaveLength(2);
  });

  it('the download timeout covers the headers only, not reading the body', async () => {
    vi.useFakeTimers();
    let push: ((b: Uint8Array) => void) | undefined;
    let end: (() => void) | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        push = (b) => c.enqueue(b);
        end = () => c.close();
      },
    });
    const fetch = vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'image/tiff' } }));
    const ms = new MapSocket({ secretKey: 'sk_live_example', fetch, timeoutMs: 1_000 });
    const file = await ms.georef.download(ID);
    const read = file.arrayBuffer();
    await vi.advanceTimersByTimeAsync(5_000);
    push!(new Uint8Array([1, 2]));
    end!();
    expect(new Uint8Array(await read)).toEqual(new Uint8Array([1, 2]));
  });

  it('a publishable key gets 403 secret_key_required from the API', async () => {
    const m = mockFetch(apiError(403, 'secret_key_required', 'This endpoint needs a secret key'));
    const ms = new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch });
    await expect(ms.georef.list()).rejects.toMatchObject({ status: 403, code: 'secret_key_required' });
  });
});
