import { MapSocketError } from './errors.js';
import { formatLatLng, HttpClient, isBrowser, Repeated, seg, toIso, type FetchLike, type Query } from './http.js';
import * as shared from './shared.js';
import type {
  CreateTilesetInput,
  CreateTilesetResult,
  DownloadedFile,
  ElevationProfile,
  ElevationProfileInput,
  GeorefImage,
  GeorefMap,
  RefreshIsochronesInput,
  RefreshIsochronesResult,
  TileBuild,
  Tileset,
  UpdateGeorefInput,
  UpdateTilesetInput,
  UploadGeorefOptions,
  Beacon,
  CreateDatasetInput,
  Dataset,
  DatasetColumn,
  DatasetImport,
  ExportDatasetOptions,
  Feature,
  FeatureId,
  FeatureInput,
  FeaturePage,
  FeaturePatch,
  FeatureQueryParams,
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

/** One isochrone recompute: the routing engine gets 15 s. */
const REFRESH_TIMEOUT_MS = 30_000;
/** A bulk recompute: the API stops starting new ones after 20 s, and the one in progress gets 15 s. */
const BULK_REFRESH_TIMEOUT_MS = 60_000;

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

  /**
   * `POST /v1/geofences/{tag}/{externalId}/refresh`: recompute an isochrone's polygon from its stored center,
   * minutes and mode (secret key; one API call). Only `geometry`, `isochroneComputedAt` and `updatedAt` change, and
   * no events are sent: each user's next `track` is compared with the new polygon.
   *
   * Errors: 409 `not_isochrone` (a circle or polygon), 409 `geofence_changed` (replaced meanwhile: get it and retry),
   * 502 `routing_unavailable` (the old polygon stays), 501 `routing_not_configured`, and 429 `rate_limited` with
   * `retryAfter` once the project's 1,000 recomputes an hour are spent (waited out and retried only when it's a
   * minute or less). Each attempt that reaches the API spends one of those, so it's retried only after 429
   * `rate_limited`, never after a timeout or a 5xx. Waits at least 30 s (the routing engine can take 15).
   */
  async refresh(tag: string, externalId: string, options: { timeoutMs?: number } = {}): Promise<Geofence> {
    const res = await this.http.request<{ geofence: Geofence }>('POST', `/v1/geofences/${seg(tag)}/${seg(externalId)}/refresh`, {
      idempotent: false,
      timeoutMs: options.timeoutMs ?? Math.max(this.http.timeoutMs, REFRESH_TIMEOUT_MS),
    });
    return res.geofence;
  }

  /**
   * `POST /v1/geofences/refresh-isochrones`: recompute up to 25 isochrones in id order, one after another (secret
   * key; one API call each one stored). While `next` isn't `null`, pass it back as `after`. `stopped` says why a call
   * ended early (`time_limit` after 20 s, `routing_unavailable` after 3 failures in a row, `rate_limited`).
   *
   * Errors: 409 `refresh_running` (another bulk call for the project is running), 429 `rate_limited` with
   * `retryAfter` when nothing could be recomputed. Retried only after 429 `rate_limited`, never after a timeout or a
   * 5xx: the first attempt may still be recomputing. Waits at least 60 s: the API works for up to 20 s, and the
   * isochrone in progress then can take 15 more.
   */
  async refreshIsochrones(input: RefreshIsochronesInput = {}, options: { timeoutMs?: number } = {}): Promise<RefreshIsochronesResult> {
    const { computedBefore, ...rest } = input;
    const body = computedBefore === undefined ? rest : { ...rest, computedBefore: toIso(computedBefore) };
    const res = await this.http.request<RefreshIsochronesResult>('POST', '/v1/geofences/refresh-isochrones', {
      body,
      idempotent: false,
      timeoutMs: options.timeoutMs ?? Math.max(this.http.timeoutMs, BULK_REFRESH_TIMEOUT_MS),
    });
    return { ...res, refreshed: res?.refreshed ?? [], failed: res?.failed ?? [], next: res?.next ?? null, stopped: res?.stopped ?? null };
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

  /**
   * `POST /v1/trips/{id}/stops/{index}/skip` (secret key): mark a pending or approaching stop `skipped` (`index` from
   * 0). Skipping the current stop makes the next one current. Returns the trip with the `user.updated_trip` event it
   * sent. 400 for the last stop (complete or cancel the trip instead), a stop already reached or skipped, an ended
   * trip or one without stops; 404 for no such stop; 409 `trip_changed` if it was restarted or deleted meanwhile.
   * Retried only after 429 `rate_limited`: a second skip that reached the API would be a 400.
   */
  async skipStop(id: string, index: number): Promise<TripResult> {
    if (!Number.isInteger(index) || index < 0) {
      throw new MapSocketError(0, 'invalid_request', `A stop index is a whole number from 0 (got ${index})`);
    }
    const res = await this.http.request<TripResult>('POST', `/v1/trips/${seg(id)}/stops/${index}/skip`, { idempotent: false });
    return { trip: res.trip, events: res.events ?? [] };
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

/** `bbox`, each `filter` as a parameter of its own, and `properties` comma-joined (`''` for none). */
function featureQuery(p: FeatureQueryParams): Query {
  const filter = p.filter === undefined ? undefined : new Repeated(typeof p.filter === 'string' ? [p.filter] : p.filter);
  return { bbox: p.bbox, filter, properties: p.properties?.join(',') };
}

/**
 * Hosted datasets: your features stored by MapSocket, served as live tiles by tilesets (`tilesets`, or the dashboard)
 * or by the dataset itself (`tiles: true`). Secret key.
 */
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

  /** `PATCH /v1/datasets/{name}`: rename it, change its description, or turn its own tiles on or off (`tiles`). */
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

  /**
   * `GET /v1/datasets/{name}/features`: one page, in the order features were added, of those the bbox and filters
   * match. With `count: true` the page also has `count` and `countCapped` (`limit: 0` for the count alone).
   */
  async listFeatures<P = Record<string, unknown>>(name: string, params: ListFeaturesParams = {}): Promise<FeaturePage<P>> {
    return this.http.request<FeaturePage<P>>('GET', `/v1/datasets/${seg(name)}/features`, {
      query: { ...featureQuery(params), limit: params.limit, cursor: params.cursor, count: params.count ? true : undefined },
    });
  }

  /**
   * Every feature (in a bbox, matching the filters), page after page:
   * `for await (const f of mapsocket.datasets.features('stores', { filter: 'status:eq:open' })) …`.
   */
  async *features<P = Record<string, unknown>>(
    name: string,
    params: Omit<ListFeaturesParams, 'cursor' | 'count'> = {},
  ): AsyncGenerator<Feature<P>, void, undefined> {
    let cursor: string | undefined;
    do {
      const page = await this.listFeatures<P>(name, { ...params, count: undefined, cursor });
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

  /**
   * `PATCH /v1/datasets/{name}/features/{id}`: set the properties it names (`null` clears one), keep the rest, and
   * replace the geometry if it has one. Resolves to the feature as it is now; 404 `not_found` if it isn't there.
   */
  async patchFeature<P = Record<string, unknown>>(name: string, id: FeatureId, patch: FeaturePatch<P>): Promise<Feature<P>> {
    return this.http.request<Feature<P>>('PATCH', `/v1/datasets/${seg(name)}/features/${seg(String(id))}`, { body: patch });
  }

  /** `DELETE /v1/datasets/{name}/features/{id}`. An id of `.` or `..` can't go in a URL, so it's deleted in a batch. */
  async deleteFeature(name: string, id: FeatureId): Promise<void> {
    if (id === '.' || id === '..') {
      await this.writeFeatures(name, { delete: [id] });
      return;
    }
    await this.http.request<void>('DELETE', `/v1/datasets/${seg(name)}/features/${seg(String(id))}`);
  }

  /** `POST /v1/datasets/{name}/features`: up to 1000 upserts, patches and deletes in all, in one transaction. */
  async writeFeatures<P = Record<string, unknown>>(name: string, input: WriteFeaturesInput<P>): Promise<WriteFeaturesResult> {
    const upsert = input.upsert?.map((f) => ({ type: 'Feature' as const, ...f }));
    return this.http.request<WriteFeaturesResult>('POST', `/v1/datasets/${seg(name)}/features`, {
      body: { upsert, patch: input.patch, delete: input.delete },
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

  /**
   * `GET /v1/datasets/{name}/export`: the whole dataset, or what `bbox` and `filter` match (with only `properties`), as
   * one FeatureCollection. A bad query is a 400 before the download starts.
   */
  async export<P = Record<string, unknown>>(
    name: string,
    options: ExportDatasetOptions = {},
  ): Promise<{ type: 'FeatureCollection'; features: Feature<P>[] }> {
    return this.http.request('GET', `/v1/datasets/${seg(name)}/export`, {
      query: featureQuery(options),
      timeoutMs: options.timeoutMs ?? Math.max(this.http.timeoutMs, LONG_TIMEOUT_MS),
    });
  }
}

/**
 * Tilesets over hosted datasets, by name (secret key): vector tiles made on demand that follow every write.
 * Tilesets over your own database (Enterprise) stay in the dashboard: by name they're 400 `dashboard_only`.
 */
export class Tilesets extends Resource {
  /** `GET /v1/tilesets`: oldest first. */
  async list(): Promise<Tileset[]> {
    const res = await this.http.request<{ tilesets?: Tileset[] }>('GET', '/v1/tilesets');
    return res?.tilesets ?? [];
  }

  /**
   * `POST /v1/tilesets`: make a tileset and start it. If it can't start, it's kept and `deployError` says why (try
   * `deploy` again). A taken name is 409 `conflict`; over the plan's tilesets or layers, 402 `plan_limit`; bad input,
   * 400 `invalid_tileset`. Retried only after 429 `rate_limited`: a second create that reached the API would be a 409.
   */
  async create(input: CreateTilesetInput): Promise<CreateTilesetResult> {
    const res = await this.http.request<CreateTilesetResult>('POST', '/v1/tilesets', { body: input, idempotent: false });
    return res.deployError ? { tileset: res.tileset, deployError: res.deployError } : { tileset: res.tileset };
  }

  /** `GET /v1/tilesets/{name}`. */
  async get(name: string): Promise<Tileset> {
    const res = await this.http.request<{ tileset: Tileset }>('GET', `/v1/tilesets/${seg(name)}`);
    return res.tileset;
  }

  /**
   * `PATCH /v1/tilesets/{name}`: zooms, layers, credits. New layers restart a running tileset. 503
   * `worker_unavailable` means the change was saved but its worker couldn't take it yet: call `deploy` (it isn't
   * retried, as the API already has the change).
   */
  async update(name: string, input: UpdateTilesetInput): Promise<Tileset> {
    const res = await this.http.request<{ tileset: Tileset }>('PATCH', `/v1/tilesets/${seg(name)}`, {
      body: input,
      noRetryCodes: ['worker_unavailable'],
    });
    return res.tileset;
  }

  /** `DELETE /v1/tilesets/{name}`: stops it and deletes it with its stored tiles. Its datasets stay. */
  async delete(name: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/tilesets/${seg(name)}`);
  }

  /** `POST /v1/tilesets/{name}/deploy`: start it again, after a failed start, a 503 on an edit, or a pause. */
  async deploy(name: string): Promise<Tileset> {
    const res = await this.http.request<{ tileset: Tileset }>('POST', `/v1/tilesets/${seg(name)}/deploy`);
    return res.tileset;
  }

  /**
   * `POST /v1/tilesets/{name}/build`: Build now, for a tileset with pre-built tiles on. Returns the build queued, or
   * the open one if there is one already. Counts against the plan's `tileBuildsPerMonth` once it starts. Retried only
   * after 429 `rate_limited`: after a timeout or 5xx the build may have been queued, and may have ended before a
   * retry, which would queue another (check `listBuilds`). Errors: 400 `not_built` (pre-built tiles off), 409 `not_running` (paused or
   * failed: `deploy` it first), 402 `plan_limit`, 429 `build_backoff` after two failed builds in a row of the same
   * definition (`retryAfter` says when; never retried), 400 `tile_builds_off` where builds aren't available.
   */
  async build(name: string): Promise<TileBuild> {
    const res = await this.http.request<{ build: TileBuild }>('POST', `/v1/tilesets/${seg(name)}/build`, { idempotent: false });
    return res.build;
  }

  /** `GET /v1/tilesets/{name}/builds`: its last 20 builds, newest first. */
  async listBuilds(name: string): Promise<TileBuild[]> {
    const res = await this.http.request<{ builds?: TileBuild[] }>('GET', `/v1/tilesets/${seg(name)}/builds`);
    return res?.builds ?? [];
  }

  /** `DELETE /v1/tilesets/{name}/builds/{buildId}`: cancel an open build; one that already ended is returned as it is. */
  async cancelBuild(name: string, buildId: string): Promise<TileBuild> {
    const res = await this.http.request<{ build: TileBuild }>('DELETE', `/v1/tilesets/${seg(name)}/builds/${seg(buildId)}`);
    return res.build;
  }
}

/**
 * Georeferenced maps (secret key, reads included): upload a scanned map or photo, place control points, pick a
 * transform, publish as raster tiles and a GeoTIFF. Not counted as API calls; the plan caps how many maps you keep.
 */
export class Georef extends Resource {
  /** `GET /v1/georef/maps`: most recently changed first. */
  async list(): Promise<GeorefMap[]> {
    const res = await this.http.request<{ maps?: GeorefMap[] }>('GET', '/v1/georef/maps');
    return res?.maps ?? [];
  }

  /**
   * `POST /v1/georef/maps`: upload an image as multipart/form-data. A `Blob`/`File`, `ArrayBuffer` or `Uint8Array`
   * (a Node `Buffer`) is sent with its length, so a file over 200 MB is refused before it's sent; a `ReadableStream`
   * is streamed (Node, Bun, Deno, edge runtimes), never held in memory, and never retried.
   *
   * Errors: 402 `plan_limit` (the plan's maps), 413 `payload_too_large`, 400 for anything but a PNG, JPEG, TIFF,
   * WebP, JPEG 2000, GIF or BMP, 503 `busy` while another upload to the project is arriving. Retried only after 429
   * `rate_limited` (never for a stream): after a timeout or 5xx the map may have been made.
   */
  async upload(image: GeorefImage, options: UploadGeorefOptions = {}): Promise<GeorefMap> {
    const timeoutMs = options.timeoutMs ?? Math.max(this.http.timeoutMs, LONG_TIMEOUT_MS);
    const ownName = typeof Blob !== 'undefined' && image instanceof Blob ? (image as Blob & { name?: unknown }).name : undefined;
    const filename = options.filename ?? (typeof ownName === 'string' && ownName ? ownName : 'image');
    let res: { map: GeorefMap };
    if (typeof ReadableStream !== 'undefined' && image instanceof ReadableStream) {
      const form = multipartStream(image, filename, options.name);
      try {
        res = await this.http.request('POST', '/v1/georef/maps', {
          rawBody: form.body,
          contentType: form.contentType,
          timeoutMs,
          maxRetries: 0,
        });
      } finally {
        // Refused before it was all sent (a 402, a 413, a dropped connection): close the caller's stream.
        await form.release();
      }
    } else {
      const form = new FormData();
      if (options.name !== undefined) form.append('name', options.name);
      const blob = image instanceof Blob ? image : new Blob([image as BlobPart]);
      form.append('file', blob, filename);
      res = await this.http.request('POST', '/v1/georef/maps', { formData: form, timeoutMs, idempotent: false });
    }
    return res.map;
  }

  /** `GET /v1/georef/maps/{id}`: poll this for `status` after `publish`. */
  async get(id: string): Promise<GeorefMap> {
    const res = await this.http.request<{ map: GeorefMap }>('GET', `/v1/georef/maps/${seg(id)}`);
    return res.map;
  }

  /**
   * `PATCH /v1/georef/maps/{id}`: control points (the whole list), transform, resampling, crop or name. What's
   * published doesn't change until you publish again. Points or a crop outside the image, or two points with one id,
   * are 400.
   */
  async update(id: string, input: UpdateGeorefInput): Promise<GeorefMap> {
    const res = await this.http.request<{ map: GeorefMap }>('PATCH', `/v1/georef/maps/${seg(id)}`, { body: input });
    return res.map;
  }

  /**
   * `POST /v1/georef/maps/{id}/publish`: queue warping and tiling of what's saved now. Resolves (202) with
   * `status: 'processing'`; poll `get` until `ready` or `failed` (`statusMessage` says why). 400 with too few enabled
   * points for the transform, or while it's already processing. Retried only after 429 `rate_limited`.
   */
  async publish(id: string): Promise<GeorefMap> {
    const res = await this.http.request<{ map: GeorefMap }>('POST', `/v1/georef/maps/${seg(id)}/publish`, { idempotent: false });
    return res.map;
  }

  /** `DELETE /v1/georef/maps/{id}`: the map, its image, GeoTIFF and tiles. */
  async delete(id: string): Promise<void> {
    await this.http.request<void>('DELETE', `/v1/georef/maps/${seg(id)}`);
  }

  /**
   * `GET /v1/georef/maps/{id}/image`: the preview to place points on (PNG or JPEG, ≤ 4096 px on the long side).
   * Divide its pixel coordinates by the map's `previewScale` for `pixel` values.
   */
  async image(id: string, options: { timeoutMs?: number } = {}): Promise<DownloadedFile> {
    return downloaded(await this.http.requestRaw('GET', `/v1/georef/maps/${seg(id)}/image`, options));
  }

  /**
   * `GET /v1/georef/maps/{id}/download`: the warped Cloud-Optimized GeoTIFF (EPSG:3857). 404 `not_published` until
   * the map has been published. `timeoutMs` covers the response's headers; stream `body` for a large file.
   */
  async download(id: string, options: { timeoutMs?: number } = {}): Promise<DownloadedFile> {
    return downloaded(await this.http.requestRaw('GET', `/v1/georef/maps/${seg(id)}/download`, options));
  }
}

function downloaded(res: Response): DownloadedFile {
  const length = res.headers.get('content-length');
  const disposition = res.headers.get('content-disposition');
  const quoted = disposition ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition) : null;
  return {
    response: res,
    get body() {
      return res.body;
    },
    contentType: res.headers.get('content-type'),
    contentLength: length !== null && /^\d+$/.test(length) ? Number(length) : null,
    filename: quoted?.[1] ?? null,
    arrayBuffer: () => res.arrayBuffer(),
    blob: () => res.blob(),
  };
}

/** A form field's name or file name, as browsers escape it. */
function formQuote(s: string): string {
  return s.replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/** multipart/form-data around a stream: `name` (if any), then the stream as `file`, read only as it's sent. */
function multipartStream(
  file: ReadableStream<Uint8Array>,
  filename: string,
  name: string | undefined,
): { body: ReadableStream<Uint8Array>; contentType: string; release(): Promise<void> } {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  const boundary = `----mapsocket${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  const enc = new TextEncoder();
  let head = '';
  if (name !== undefined) head += `--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\n${name}\r\n`;
  head += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${formQuote(filename)}"\r\n`;
  head += 'Content-Type: application/octet-stream\r\n\r\n';
  const reader = file.getReader();
  let started = false;
  let finished = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true;
        controller.enqueue(enc.encode(head));
        return;
      }
      const { done, value } = await reader.read();
      if (!done) {
        controller.enqueue(value);
        return;
      }
      finished = true;
      controller.enqueue(enc.encode(`\r\n--${boundary}--\r\n`));
      controller.close();
    },
    cancel(reason) {
      finished = true;
      return reader.cancel(reason);
    },
  });
  /** Cancel the source if it wasn't read to the end, and let go of it either way. */
  const release = async () => {
    if (!finished) {
      finished = true;
      await reader.cancel('MapSocket upload ended').catch(() => {});
    }
    try {
      reader.releaseLock();
    } catch {
      /* a read still pending: the cancel above settles it */
    }
  };
  return { body, contentType: `multipart/form-data; boundary=${boundary}`, release };
}

/** `elevation(points)` and `elevation.profile(input)`: either key. */
export interface ElevationApi {
  /** `GET /v1/elevation`: ground elevation at 1–100 points. */
  (points: LatLng[], options?: ElevationOptions): Promise<ElevationResponse>;
  /**
   * `POST /v1/elevation/profile`: an elevation profile along a GeoJSON LineString or an encoded polyline, sampled
   * at `samples` points (2–100, default 100) or every `spacing` meters. One API call, whatever the sample count.
   */
  profile(input: ElevationProfileInput): Promise<ElevationProfile>;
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
  readonly tilesets: Tilesets;
  readonly georef: Georef;
  /**
   * `elevation(points, { units })` (`GET /v1/elevation`, 1–100 points) and `elevation.profile(input)`
   * (`POST /v1/elevation/profile`). Either key.
   */
  readonly elevation: ElevationApi;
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
    this.tilesets = new Tilesets(this.http);
    this.georef = new Georef(this.http);
    const http = this.http;
    this.elevation = Object.assign(
      (points: LatLng[], options: ElevationOptions = {}) => shared.getElevation(http, points, options),
      { profile: (input: ElevationProfileInput) => shared.getElevationProfile(http, input) },
    );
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
}
