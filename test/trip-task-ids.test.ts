import { describe, expect, it } from 'vitest';
import { MapSocket, type GeoEvent, type Trip } from '../src/index.js';
import { MapSocketBrowser, type StorageLike } from '../src/browser.js';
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

  it('the browser tracker passes them through startTrip', async () => {
    const m = mockFetch(json(201, { trip, events: [] }));
    const map = new Map<string, string>();
    const storage: StorageLike = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
    const tracker = new MapSocketBrowser();
    tracker.initialize('pk_live_example', { fetch: m.fetch, storage, maxRetries: 0, logLevel: 'none' });
    tracker.setUserId('driver-118');
    await tracker.startTrip({ externalId: 'order-1041', externalProjectId: 'proj-17', externalTaskId: 'task-204' });
    expect(m.calls[0]!.body).toMatchObject({ userId: 'driver-118', externalProjectId: 'proj-17', externalTaskId: 'task-204' });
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
