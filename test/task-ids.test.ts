import { describe, expect, it } from 'vitest';
import { MapSocket, type GeoEvent, type Geofence, type Trip } from '../src/index.js';
import { MapSocketBrowser } from '../src/browser.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch']) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries: 0 });
}

const trip: Trip = {
  id: '6f1c2a4e-0000-4000-8000-000000000001',
  externalId: 'order-1041',
  userId: 'driver-118',
  externalProjectId: 'proj-17',
  externalTaskId: 'task-204',
  mode: 'car',
  status: 'started',
};

const startedEvent: GeoEvent = {
  id: 'e1',
  type: 'user.started_trip',
  userId: 'driver-118',
  createdAt: '2026-11-04T16:38:20.922Z',
  trip: {
    id: trip.id,
    externalId: 'order-1041',
    status: 'started',
    externalProjectId: 'proj-17',
    externalTaskId: 'task-204',
  },
};

describe('trip project and task ids', () => {
  it('trips.create sends externalProjectId and externalTaskId, and returns them on the trip and its events', async () => {
    const m = mockFetch(json(201, { trip, events: [startedEvent] }));
    const res = await client(m.fetch).trips.create({
      externalId: 'order-1041',
      userId: 'driver-118',
      externalProjectId: 'proj-17',
      externalTaskId: 'task-204',
    });
    expect(m.calls[0]!.method).toBe('POST');
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/trips`);
    expect(m.calls[0]!.body).toEqual({
      externalId: 'order-1041',
      userId: 'driver-118',
      externalProjectId: 'proj-17',
      externalTaskId: 'task-204',
    });
    expect(res.trip.externalProjectId).toBe('proj-17');
    expect(res.trip.externalTaskId).toBe('task-204');
    expect(res.events[0]!.trip?.externalTaskId).toBe('task-204');
  });

  it('sends explicit nulls as given', async () => {
    const m = mockFetch(json(201, { trip: { ...trip, externalProjectId: null, externalTaskId: null }, events: [] }));
    const res = await client(m.fetch).trips.create({
      externalId: 'order-1041',
      userId: 'driver-118',
      externalProjectId: null,
      externalTaskId: null,
    });
    expect(m.calls[0]!.body).toMatchObject({ externalProjectId: null, externalTaskId: null });
    expect(res.trip.externalProjectId).toBeNull();
  });

  it('a pair another active trip holds comes back as 409 task_taken', async () => {
    const m = mockFetch(apiError(409, 'task_taken', 'Project "proj-17" task "task-204" already has an active trip.'));
    await expect(
      client(m.fetch).trips.create({ externalId: 'o2', userId: 'u2', externalProjectId: 'proj-17', externalTaskId: 'task-204' }),
    ).rejects.toMatchObject({ status: 409, code: 'task_taken' });
  });

  it('need a secret key: a publishable key gets 403 secret_key_required, and startTrip leaves them out', async () => {
    const m = mockFetch(apiError(403, 'secret_key_required', 'A trip with project and task ids needs a secret key.'));
    const pk = new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch, maxRetries: 0 });
    await expect(
      pk.trips.create({ externalId: 'o1', userId: 'u1', externalProjectId: 'proj-17', externalTaskId: 'task-204' }),
    ).rejects.toMatchObject({ status: 403, code: 'secret_key_required' });
    const tracker = new MapSocketBrowser();
    // Type-level only: never called.
    const start = () =>
      // @ts-expect-error a trip's project and task ids need a secret key
      tracker.startTrip({ externalId: 'o1', externalProjectId: 'proj-17', externalTaskId: 'task-204' });
    expect(typeof start).toBe('function');
  });

  it('trips.list filters by externalProjectId and externalTaskId', async () => {
    const m = mockFetch(json(200, { trips: [trip] }));
    expect(await client(m.fetch).trips.list({ externalProjectId: 'proj-17', externalTaskId: 'task-204', status: ['started', 'approaching'] })).toEqual([trip]);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/trips?externalProjectId=proj-17&externalTaskId=task-204&status=started%2Capproaching`);
  });

  it('events.list filters by tripId, externalProjectId and externalTaskId', async () => {
    const m = mockFetch(json(200, { events: [startedEvent] }));
    const events = await client(m.fetch).events.list({ tripId: trip.id, externalProjectId: 'proj 17', externalTaskId: 'task-204' });
    expect(events).toEqual([startedEvent]);
    expect(m.calls[0]!.url).toBe(
      `${BASE}/v1/events?tripId=6f1c2a4e-0000-4000-8000-000000000001&externalProjectId=proj%2017&externalTaskId=task-204`,
    );
  });
});

const zone: Geofence = {
  id: 'g1',
  type: 'polygon',
  tag: 'zone',
  externalId: 'z1',
  externalProjectId: 'proj-17',
  externalTaskId: 'task-204',
};
const square = {
  type: 'Polygon' as const,
  coordinates: [[[-73.992, 40.738], [-73.986, 40.738], [-73.986, 40.743], [-73.992, 40.743], [-73.992, 40.738]]] as [number, number][][],
};

describe('geofence project and task ids', () => {
  it('geofences.create and upsert send them; the geofence has them', async () => {
    const m = mockFetch(json(200, { geofence: zone }));
    const ms = client(m.fetch);
    const created = await ms.geofences.create({
      type: 'polygon',
      tag: 'zone',
      externalId: 'z1',
      geometry: square,
      externalProjectId: 'proj-17',
      externalTaskId: 'task-204',
    });
    expect(created.externalProjectId).toBe('proj-17');
    expect(m.calls[0]!.body).toEqual({
      type: 'polygon',
      tag: 'zone',
      externalId: 'z1',
      geometry: square,
      externalProjectId: 'proj-17',
      externalTaskId: 'task-204',
    });
    await ms.geofences.upsert('zone', 'z1', { type: 'polygon', geometry: square, externalProjectId: null, externalTaskId: null });
    expect(`${m.calls[1]!.method} ${m.calls[1]!.url}`).toBe(`PUT ${BASE}/v1/geofences/zone/z1`);
    expect(m.calls[1]!.body).toEqual({ type: 'polygon', geometry: square, externalProjectId: null, externalTaskId: null });
  });

  it('a pair another geofence has comes back as 409 task_taken', async () => {
    const m = mockFetch(apiError(409, 'task_taken', 'Project "proj-17" task "task-204" already has a geofence.'));
    await expect(
      client(m.fetch).geofences.upsert('zone', 'z2', { type: 'polygon', geometry: square, externalProjectId: 'proj-17', externalTaskId: 'task-204' }),
    ).rejects.toMatchObject({ status: 409, code: 'task_taken' });
  });

  it('geofences.list filters by them', async () => {
    const m = mockFetch(json(200, { geofences: [zone] }));
    expect(await client(m.fetch).geofences.list({ tag: 'zone', externalProjectId: 'proj-17', externalTaskId: 'task-204' })).toEqual([zone]);
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/geofences?tag=zone&externalProjectId=proj-17&externalTaskId=task-204`);
  });

  it("events and users carry them in the geofence ref when it has them", async () => {
    const ref = { id: 'g1', tag: 'zone', externalId: 'z1', externalProjectId: 'proj-17', externalTaskId: 'task-204', description: '' };
    const event = { id: 'e2', type: 'user.entered_geofence', userId: 'driver-118', createdAt: '2026-11-04T16:38:21.007Z', geofence: ref };
    const m = mockFetch(json(200, { events: [event] }), json(200, { user: { userId: 'driver-118', geofences: [ref] } }));
    const ms = client(m.fetch);
    const [e] = await ms.events.list({ externalProjectId: 'proj-17' });
    expect(e!.geofence?.externalTaskId).toBe('task-204');
    const user = await ms.users.get('driver-118');
    expect(user.geofences?.[0]?.externalProjectId).toBe('proj-17');
  });

  it('geofences.checkOne returns them on the geofence when it has them, and leaves them out otherwise', async () => {
    const task = { id: 'g1', tag: 'zone', externalId: 'z1', externalProjectId: 'proj-17', externalTaskId: 'task-204', description: '' };
    const plain = { id: 'g2', tag: 'zone', externalId: 'z2', description: '' };
    const m = mockFetch(json(200, { inside: true, distance: 0, geofence: task }), json(200, { inside: false, distance: 212.4, geofence: plain }));
    const ms = client(m.fetch);
    const one = await ms.geofences.checkOne('zone', 'z1', { latitude: 41.4, longitude: 2.1 });
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/geofences/zone/z1/check?coordinates=41.4%2C2.1`);
    expect([one.geofence?.externalProjectId, one.geofence?.externalTaskId]).toEqual(['proj-17', 'task-204']);
    const other = await ms.geofences.checkOne('zone', 'z2', { latitude: 41.4, longitude: 2.1 });
    expect(other.geofence).toEqual(plain);
    expect(other.geofence?.externalTaskId).toBeUndefined();
  });
});
