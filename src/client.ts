import { MapSocketError } from './errors.js';
import { formatLatLng, HttpClient, isBrowser, seg, type FetchLike } from './http.js';
import * as shared from './shared.js';
import type {
  Beacon,
  CreateDatasetInput,
  Dataset,
  DatasetColumn,
  DatasetImport,
  Feature,
  FeatureId,
  FeatureInput,
  FeaturePage,
  ImportDatasetOptions,
  ListFeaturesParams,
  UpdateDatasetInput,
  WriteFeaturesInput,
  WriteFeaturesResult,
  CheckPointsInput,
  ContextResponse,
  CreateBeaconInput,
  CreateGeofenceInput,
  CreatePlaceInput,
  CreateTripInput,
  ElevationOptions,
  ElevationResponse,
  FraudAttestInput,
  FraudAttestResult,
  FraudBlockItem,
  FraudBlockResult,
  FraudChallenge,
  FraudChallengeInput,
  FraudCheckInput,
  FraudCheckResult,
  FraudSignalRecord,
  FraudUnblockResult,
  FraudUserResult,
  ListFraudSignalsParams,
  GeoEvent,
  Geofence,
  GeofenceCheckResult,
  GeofenceWithDistance,
  ImportGeofencesInput,
  ImportGeofencesResult,
  LatLng,
  ListBeaconsParams,
  ListEventsParams,
  ListGeofencesParams,
  ListGeofenceUsersParams,
  ListPlacesParams,
  ListTripsParams,
  ListUsersParams,
  Place,
  PlaceWithDistance,
  PointCheckResult,
  SearchGeofencesParams,
  SearchPlacesParams,
  SearchUsersParams,
  TrackedUser,
  TrackedUserWithDistance,
  TrackInput,
  TrackResponse,
  Trip,
  TripResult,
  UpdateTripInput,
  UpsertBeaconInput,
  UpsertGeofenceInput,
  Verification,
} from './types.js';

export interface MapSocketOptions {
  /** `sk_live_…`: server only. Every endpoint. */
  secretKey?: string;
  /** `pk_live_…`: track, context, search, elevation, checks and trip create/update. */
  publishableKey?: string;
  /** Default `https://api.mapsocket.com`. */
  baseUrl?: string;
  /** Per attempt. Default 10000. */
  timeoutMs?: number;
  /** Automatic retries on 429 `rate_limited`, 502/503/504 and network errors. Default 3; 0 turns them off. */
  maxRetries?: number;
  /** A fetch implementation. Default: the global `fetch`. */
  fetch?: FetchLike;
  /**
   * Allow a secret key in a browser. Never do this in a page real users load: anyone could read the key.
   * Use the publishable key, or `@mapsocket/sdk/browser`.
   */
  dangerouslyAllowBrowser?: boolean;
}

abstract class Resource {
  constructor(protected readonly http: HttpClient) {}
}

/** Geofence CRUD, import, search and checks. */
export class Geofences extends Resource {
  /** `GET /v1/geofences` (secret key). */
  async list(params: ListGeofencesParams = {}): Promise<Geofence[]> {
    const res = await this.http.request<{ geofences?: Geofence[] }>('GET', '/v1/geofences', { query: { ...params } });
    return res?.geofences ?? [];
  }

  /** `POST /v1/geofences` (secret key). */
  async create(input: CreateGeofenceInput): Promise<Geofence> {
    const res = await this.http.request<{ geofence: Geofence }>('POST', '/v1/geofences', { body: input });
    return res.geofence;
  }

  /** `GET /v1/geofences/{tag}/{externalId}` (secret key). */
  async get(tag: string, externalId: string): Promise<Geofence> {
    const res = await this.http.request<{ geofence: Geofence }>('GET', `/v1/geofences/${seg(tag)}/${seg(externalId)}`);
    return res.geofence;
  }

  /** `PUT /v1/geofences/{tag}/{externalId}`: create or replace (secret key). */
  async upsert(tag: string, externalId: string, input: UpsertGeofenceInput): Promise<Geofence> {
    const res = await this.http.request<{ geofence: Geofence }>('PUT', `/v1/geofences/${seg(tag)}/${seg(externalId)}`, {
      body: input,
    });
    return res.geofence;
  }

  /** `DELETE /v1/geofences/{tag}/{externalId}` (secret key). */
  async delete(tag: string, externalId: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/geofences/${seg(tag)}/${seg(externalId)}`);
  }

  /** `POST /v1/geofences/import`: a GeoJSON FeatureCollection or a CSV (secret key). */
  async import(input: ImportGeofencesInput): Promise<ImportGeofencesResult> {
    return this.http.request<ImportGeofencesResult>('POST', '/v1/geofences/import', { body: input });
  }

  /** `GET /v1/search/geofences`: geofences near a point, nearest first. */
  async search(params: SearchGeofencesParams): Promise<GeofenceWithDistance[]> {
    const res = await this.http.request<{ geofences?: GeofenceWithDistance[] }>('GET', '/v1/search/geofences', {
      query: { near: formatLatLng(params.near), radius: params.radius, tags: params.tags, limit: params.limit },
    });
    return res?.geofences ?? [];
  }

  /** `POST /v1/geofences/check`: which geofences contain each of up to 1000 points. Stateless, fires no events. */
  async check(input: CheckPointsInput): Promise<PointCheckResult[]> {
    const res = await this.http.request<{ results?: PointCheckResult[] }>('POST', '/v1/geofences/check', { body: input });
    return res?.results ?? [];
  }

  /** `GET /v1/geofences/{tag}/{externalId}/check`: is a point inside this geofence, and how far from its edge. */
  async checkOne(tag: string, externalId: string, point: LatLng): Promise<GeofenceCheckResult> {
    return this.http.request<GeofenceCheckResult>('GET', `/v1/geofences/${seg(tag)}/${seg(externalId)}/check`, {
      query: { coordinates: formatLatLng(point) },
    });
  }

  /** `GET /v1/geofences/{tag}/{externalId}/users`: users inside this geofence now (secret key). */
  async listUsers(tag: string, externalId: string, params: ListGeofenceUsersParams = {}): Promise<TrackedUser[]> {
    const res = await this.http.request<{ users?: TrackedUser[] }>('GET', `/v1/geofences/${seg(tag)}/${seg(externalId)}/users`, {
      query: { ...params },
    });
    return res?.users ?? [];
  }
}

/** Trips: a user travelling to a destination geofence, with ETA and arrival events. */
export class Trips extends Resource {
  /** `GET /v1/trips` (secret key). */
  async list(params: ListTripsParams = {}): Promise<Trip[]> {
    const res = await this.http.request<{ trips?: Trip[] }>('GET', '/v1/trips', { query: { ...params } });
    return res?.trips ?? [];
  }

  /** `POST /v1/trips`: start a trip. Returns it with the events it fired. */
  create(input: CreateTripInput): Promise<TripResult> {
    return shared.createTrip(this.http, input);
  }

  /** `GET /v1/trips/{id}` (secret key). `id` is the trip's id or externalId. */
  async get(id: string): Promise<Trip> {
    const res = await this.http.request<{ trip: Trip }>('GET', `/v1/trips/${seg(id)}`);
    return res.trip;
  }

  /** `PATCH /v1/trips/{id}`: change status, destination, mode… Returns it with the events it fired. */
  update(id: string, input: UpdateTripInput): Promise<TripResult> {
    return shared.updateTrip(this.http, id, input);
  }

  /** `DELETE /v1/trips/{id}` (secret key). */
  async delete(id: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/trips/${seg(id)}`);
  }
}

/** Geofence, place, region, beacon and trip events. */
export class Events extends Resource {
  /** `GET /v1/events` (secret key), newest first. */
  async list(params: ListEventsParams = {}): Promise<GeoEvent[]> {
    const res = await this.http.request<{ events?: GeoEvent[] }>('GET', '/v1/events', { query: { ...params } });
    return res?.events ?? [];
  }

  /** `GET /v1/events/{id}` (secret key). */
  async get(id: string): Promise<GeoEvent> {
    const res = await this.http.request<{ event: GeoEvent }>('GET', `/v1/events/${seg(id)}`);
    return res.event;
  }

  /** `DELETE /v1/events/{id}` (secret key). */
  async delete(id: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/events/${seg(id)}`);
  }

  /** `POST /v1/events/{id}/verification`: mark an event accepted or rejected (secret key). */
  async verify(id: string, verification: Verification): Promise<GeoEvent> {
    const res = await this.http.request<{ event: GeoEvent }>('POST', `/v1/events/${seg(id)}/verification`, {
      body: { verification },
    });
    return res.event;
  }
}

/** Tracked users. */
export class Users extends Resource {
  /** `GET /v1/users` (secret key). */
  async list(params: ListUsersParams = {}): Promise<TrackedUser[]> {
    const res = await this.http.request<{ users?: TrackedUser[] }>('GET', '/v1/users', { query: { ...params } });
    return res?.users ?? [];
  }

  /** `GET /v1/users/{userId}` (secret key). */
  async get(userId: string): Promise<TrackedUser> {
    const res = await this.http.request<{ user: TrackedUser }>('GET', `/v1/users/${seg(userId)}`);
    return res.user;
  }

  /** `DELETE /v1/users/{userId}`: the user and their location history (secret key). */
  async delete(userId: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/users/${seg(userId)}`);
  }

  /** `GET /v1/search/users`: users near a point, nearest first (secret key). */
  async search(params: SearchUsersParams): Promise<TrackedUserWithDistance[]> {
    const res = await this.http.request<{ users?: TrackedUserWithDistance[] }>('GET', '/v1/search/users', {
      query: {
        near: formatLatLng(params.near),
        radius: params.radius,
        updatedAfter: params.updatedAfter,
        limit: params.limit,
      },
    });
    return res?.users ?? [];
  }
}

/** iBeacon and Eddystone beacons (secret key). */
export class Beacons extends Resource {
  /** `GET /v1/beacons`. */
  async list(params: ListBeaconsParams = {}): Promise<Beacon[]> {
    const res = await this.http.request<{ beacons?: Beacon[] }>('GET', '/v1/beacons', { query: { ...params } });
    return res?.beacons ?? [];
  }

  /** `POST /v1/beacons`: create, or update the beacon with the same tag and externalId. */
  async create(input: CreateBeaconInput): Promise<Beacon> {
    const res = await this.http.request<{ beacon: Beacon }>('POST', '/v1/beacons', { body: input });
    return res.beacon;
  }

  /** `GET /v1/beacons/{tag}/{externalId}`. */
  async get(tag: string, externalId: string): Promise<Beacon> {
    const res = await this.http.request<{ beacon: Beacon }>('GET', `/v1/beacons/${seg(tag)}/${seg(externalId)}`);
    return res.beacon;
  }

  /** `PUT /v1/beacons/{tag}/{externalId}`: create or replace. */
  async upsert(tag: string, externalId: string, input: UpsertBeaconInput): Promise<Beacon> {
    const res = await this.http.request<{ beacon: Beacon }>('PUT', `/v1/beacons/${seg(tag)}/${seg(externalId)}`, {
      body: input,
    });
    return res.beacon;
  }

  /** `DELETE /v1/beacons/{tag}/{externalId}`. */
  async delete(tag: string, externalId: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/beacons/${seg(tag)}/${seg(externalId)}`);
  }
}

/** Your own (custom) places. Shared OSM places are searched with `searchPlaces`. */
export class Places extends Resource {
  /** `GET /v1/places` (secret key). */
  async list(params: ListPlacesParams = {}): Promise<Place[]> {
    const res = await this.http.request<{ places?: Place[] }>('GET', '/v1/places', { query: { ...params } });
    return res?.places ?? [];
  }

  /** `POST /v1/places` (secret key). Creates, or updates the place with the same externalId. */
  async create(input: CreatePlaceInput): Promise<Place> {
    const res = await this.http.request<{ place: Place }>('POST', '/v1/places', { body: input });
    return res.place;
  }

  /** `DELETE /v1/places/{id}` (secret key). `id` is the place's id or externalId. */
  async delete(id: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/places/${seg(id)}`);
  }
}

/**
 * Fraud checks: score a fix, read a user's fraud state and signals, block or unblock users (secret key). Also relays
 * device attestation (`challenge`, `attest`; either key).
 */
export class Fraud extends Resource {
  /**
   * `POST /v1/fraud/check`: score a fix the way `track` would, without storing it or changing the user. With a
   * `userId`, the user's recent fixes and block state count. Paid plans; counts as an API call.
   */
  async check(input: FraudCheckInput): Promise<FraudCheckResult> {
    return this.http.request<FraudCheckResult>('POST', '/v1/fraud/check', { body: input });
  }

  /** `GET /v1/fraud/users/{userId}`: the user's current fraud state and their latest signals (up to 50). */
  async getUser(userId: string): Promise<FraudUserResult> {
    const res = await this.http.request<FraudUserResult>('GET', `/v1/fraud/users/${seg(userId)}`);
    return { ...res, signals: res?.signals ?? [] };
  }

  /** `GET /v1/fraud/signals`: the signals that fired, newest first. Page with `before` (the last signal's id). */
  async listSignals(params: ListFraudSignalsParams = {}): Promise<FraudSignalRecord[]> {
    const res = await this.http.request<{ signals?: FraudSignalRecord[] }>('GET', '/v1/fraud/signals', {
      query: { ...params },
    });
    return res?.signals ?? [];
  }

  /**
   * `POST /v1/fraud/challenge` (paid plans, either key, not an API call): a single-use nonce, valid 5 minutes, for
   * one attestation by this user's device. The mobile SDKs normally do this themselves; call it to relay
   * attestation for your own app through your server. At most 10 a minute per device (429 `rate_limited`).
   */
  async challenge(input: FraudChallengeInput): Promise<FraudChallenge> {
    return this.http.request<FraudChallenge>('POST', '/v1/fraud/challenge', { body: input });
  }

  /**
   * `POST /v1/fraud/attest` (paid plans, either key, not an API call): check what the device produced with a
   * `challenge` nonce and store its verdict, which the integrity signals then use. The mobile SDKs normally do this
   * themselves; call it to relay attestation for your own app. Errors: 409 `attestation_off`,
   * `attestation_not_configured` or `attestation_key_unknown`; 400 `invalid_nonce` (the nonce is used up either
   * way: get a new one) or `invalid_attestation`. Retried only after 429 `rate_limited`: the nonce is single use, so
   * a retry after a timeout or 5xx that reached the API would only get `invalid_nonce` in place of the verdict.
   */
  async attest(input: FraudAttestInput): Promise<FraudAttestResult> {
    return this.http.request<FraudAttestResult>('POST', '/v1/fraud/attest', { body: input, idempotent: false });
  }

  /** `POST /v1/fraud/block`: 1–500 users. */
  async block(items: FraudBlockItem[]): Promise<FraudBlockResult> {
    return this.http.request<FraudBlockResult>('POST', '/v1/fraud/block', { body: { items } });
  }

  /** `POST /v1/fraud/unblock`: 1–500 user ids. */
  async unblock(userIds: string[]): Promise<FraudUnblockResult> {
    return this.http.request<FraudUnblockResult>('POST', '/v1/fraud/unblock', {
      body: { items: userIds.map((userId) => ({ userId })) },
    });
  }
}

/** Uploads and exports wait at least this long per attempt (or the client's timeout, if it's longer). */
const LONG_TIMEOUT_MS = 120_000;

/** Hosted datasets: your features stored by MapSocket, served as live tiles by tilesets made in the dashboard (secret key). */
export class Datasets extends Resource {
  /** `GET /v1/datasets`. */
  async list(): Promise<Dataset[]> {
    const res = await this.http.request<{ datasets?: Dataset[] }>('GET', '/v1/datasets');
    return res?.datasets ?? [];
  }

  /** `POST /v1/datasets`: an empty dataset. */
  async create(input: CreateDatasetInput): Promise<Dataset> {
    const res = await this.http.request<{ dataset: Dataset }>('POST', '/v1/datasets', { body: input, idempotent: false });
    return res.dataset;
  }

  /** `GET /v1/datasets/{name}`. */
  async get(name: string): Promise<Dataset> {
    const res = await this.http.request<{ dataset: Dataset }>('GET', `/v1/datasets/${seg(name)}`);
    return res.dataset;
  }

  /** `PATCH /v1/datasets/{name}`: rename it or change its description. */
  async update(name: string, input: UpdateDatasetInput): Promise<Dataset> {
    const res = await this.http.request<{ dataset: Dataset }>('PATCH', `/v1/datasets/${seg(name)}`, { body: input });
    return res.dataset;
  }

  /** `DELETE /v1/datasets/{name}`: the dataset and every feature in it. */
  async delete(name: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/datasets/${seg(name)}`);
  }

  /** `POST /v1/datasets/{name}/columns`: `null` on every feature so far. */
  async addColumn(name: string, column: DatasetColumn): Promise<Dataset> {
    const res = await this.http.request<{ dataset: Dataset }>('POST', `/v1/datasets/${seg(name)}/columns`, {
      body: column,
      idempotent: false,
    });
    return res.dataset;
  }

  /** `DELETE /v1/datasets/{name}/columns/{column}`: the column and its values. */
  async dropColumn(name: string, column: string): Promise<Dataset> {
    const res = await this.http.request<{ dataset: Dataset }>('DELETE', `/v1/datasets/${seg(name)}/columns/${seg(column)}`);
    return res.dataset;
  }

  /** `GET /v1/datasets/{name}/features`: one page, in the order features were added. */
  async listFeatures<P = Record<string, unknown>>(name: string, params: ListFeaturesParams = {}): Promise<FeaturePage<P>> {
    return this.http.request<FeaturePage<P>>('GET', `/v1/datasets/${seg(name)}/features`, {
      query: { bbox: params.bbox, limit: params.limit, cursor: params.cursor },
    });
  }

  /** Every feature (in a bbox), page after page: `for await (const f of mapsocket.datasets.features('stores')) …`. */
  async *features<P = Record<string, unknown>>(
    name: string,
    params: Omit<ListFeaturesParams, 'cursor'> = {},
  ): AsyncGenerator<Feature<P>, void, undefined> {
    let cursor: string | undefined;
    do {
      const page = await this.listFeatures<P>(name, { ...params, cursor });
      yield* page.features ?? [];
      const next = page.nextCursor ?? undefined;
      if (next !== undefined && next === cursor) {
        throw new MapSocketError(0, 'invalid_response', `The features of "${name}" returned the same page twice`);
      }
      cursor = next;
    } while (cursor);
  }

  /** `GET /v1/datasets/{name}/features/{id}`. */
  async getFeature<P = Record<string, unknown>>(name: string, id: FeatureId): Promise<Feature<P>> {
    return this.http.request<Feature<P>>('GET', `/v1/datasets/${seg(name)}/features/${seg(String(id))}`);
  }

  /** `PUT /v1/datasets/{name}/features/{id}`: create or replace one feature. */
  async putFeature<P = Record<string, unknown>>(name: string, id: FeatureId, feature: Omit<FeatureInput<P>, 'id'>): Promise<Feature<P>> {
    return this.http.request<Feature<P>>('PUT', `/v1/datasets/${seg(name)}/features/${seg(String(id))}`, {
      body: { type: 'Feature', ...feature },
    });
  }

  /** `DELETE /v1/datasets/{name}/features/{id}`. An id of `.` or `..` can't go in a URL, so it's deleted in a batch. */
  async deleteFeature(name: string, id: FeatureId): Promise<void> {
    if (id === '.' || id === '..') {
      await this.writeFeatures(name, { delete: [id] });
      return;
    }
    await this.http.request<void>('DELETE', `/v1/datasets/${seg(name)}/features/${seg(String(id))}`);
  }

  /** `POST /v1/datasets/{name}/features`: up to 1000 upserts and deletes, in one transaction. */
  async writeFeatures<P = Record<string, unknown>>(name: string, input: WriteFeaturesInput<P>): Promise<WriteFeaturesResult> {
    const upsert = input.upsert?.map((f) => ({ type: 'Feature' as const, ...f }));
    return this.http.request<WriteFeaturesResult>('POST', `/v1/datasets/${seg(name)}/features`, {
      body: { upsert, delete: input.delete },
    });
  }

  /**
   * `POST /v1/datasets/{name}/import`: queue a file, loaded in one transaction. Follow it with `getImport`.
   * Only retried when the API turned it away unread (429 `rate_limited`): an append import sent twice would load the
   * file twice.
   */
  async import(name: string, file: string | Blob | ArrayBuffer | Uint8Array, options: ImportDatasetOptions): Promise<DatasetImport> {
    const { timeoutMs = Math.max(this.http.timeoutMs, LONG_TIMEOUT_MS), ...query } = options;
    const res = await this.http.request<{ import: DatasetImport }>('POST', `/v1/datasets/${seg(name)}/import`, {
      query: { ...query },
      rawBody: file,
      timeoutMs,
      idempotent: false,
    });
    return res.import;
  }

  /** `GET /v1/datasets/{name}/imports/{id}`. */
  async getImport(name: string, id: string): Promise<DatasetImport> {
    const res = await this.http.request<{ import: DatasetImport }>('GET', `/v1/datasets/${seg(name)}/imports/${seg(id)}`);
    return res.import;
  }

  /** `GET /v1/datasets/{name}/imports`: the last 50, newest first. */
  async listImports(name: string): Promise<DatasetImport[]> {
    const res = await this.http.request<{ imports?: DatasetImport[] }>('GET', `/v1/datasets/${seg(name)}/imports`);
    return res?.imports ?? [];
  }

  /** `GET /v1/datasets/{name}/export`: the whole dataset as one FeatureCollection. */
  async export<P = Record<string, unknown>>(name: string, options: { timeoutMs?: number } = {}): Promise<{ type: 'FeatureCollection'; features: Feature<P>[] }> {
    return this.http.request('GET', `/v1/datasets/${seg(name)}/export`, {
      timeoutMs: options.timeoutMs ?? Math.max(this.http.timeoutMs, LONG_TIMEOUT_MS),
    });
  }
}

/**
 * The MapSocket API client for servers (Node 20+, Bun, Deno, edge runtimes).
 *
 * ```ts
 * const mapsocket = new MapSocket({ secretKey: process.env.MAPSOCKET_SECRET_KEY });
 * const geofences = await mapsocket.geofences.list({ tag: 'stores' });
 * ```
 */
export class MapSocket {
  readonly geofences: Geofences;
  readonly trips: Trips;
  readonly events: Events;
  readonly users: Users;
  readonly beacons: Beacons;
  readonly places: Places;
  readonly fraud: Fraud;
  readonly datasets: Datasets;
  /** The key kind this client was made with. */
  readonly keyType: 'secret' | 'publishable';
  private readonly http: HttpClient;

  constructor(options: MapSocketOptions) {
    const { secretKey, publishableKey } = options ?? {};
    if (secretKey && publishableKey) {
      throw new MapSocketError(0, 'invalid_options', 'Pass either secretKey or publishableKey, not both.');
    }
    const key = (secretKey ?? publishableKey ?? '').trim();
    if (!key) {
      throw new MapSocketError(0, 'invalid_options', 'A key is required: new MapSocket({ secretKey: "sk_live_…" }).');
    }
    if (secretKey !== undefined && !key.startsWith('sk_')) {
      throw new MapSocketError(0, 'invalid_options', 'secretKey must be a secret key (sk_live_…).');
    }
    if (publishableKey !== undefined && !key.startsWith('pk_')) {
      throw new MapSocketError(0, 'invalid_options', 'publishableKey must be a publishable key (pk_live_…).');
    }
    if (secretKey !== undefined && isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new MapSocketError(
        0,
        'invalid_options',
        'Secret keys must never ship in browsers; use a publishable key (pk_live_…) or @mapsocket/sdk/browser.',
      );
    }
    this.keyType = secretKey !== undefined ? 'secret' : 'publishable';
    this.http = new HttpClient({
      apiKey: key,
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      fetch: options.fetch,
    });
    this.geofences = new Geofences(this.http);
    this.trips = new Trips(this.http);
    this.events = new Events(this.http);
    this.users = new Users(this.http);
    this.beacons = new Beacons(this.http);
    this.places = new Places(this.http);
    this.fraud = new Fraud(this.http);
    this.datasets = new Datasets(this.http);
  }

  /** `POST /v1/track`: record a location for a user and get the events it fired. */
  track(input: TrackInput): Promise<TrackResponse> {
    return shared.track(this.http, input);
  }

  /** `GET /v1/context`: geofences, place, country and state at a point. Fires no events. */
  context(at: LatLng): Promise<ContextResponse> {
    return shared.getContext(this.http, at);
  }

  /** `GET /v1/search/places`: places near a point, nearest first. */
  searchPlaces(params: SearchPlacesParams): Promise<PlaceWithDistance[]> {
    return shared.searchPlaces(this.http, params);
  }

  /** `GET /v1/elevation`: ground elevation at 1–100 points. */
  elevation(points: LatLng[], options: ElevationOptions = {}): Promise<ElevationResponse> {
    return shared.getElevation(this.http, points, options);
  }
}
