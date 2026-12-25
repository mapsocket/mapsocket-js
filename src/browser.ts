/**
 * `@mapsocket/sdk/browser`: location tracking from a web page with a publishable key.
 *
 * ```ts
 * import { MapSocket } from '@mapsocket/sdk/browser';
 * MapSocket.initialize('pk_live_example');
 * MapSocket.setUserId('user-123');
 * MapSocket.on('events', (events) => console.log(events));
 * await MapSocket.trackOnce();
 * ```
 */
import { MapSocketError, SECRET_KEY_IN_APP_MESSAGE } from './errors.js';
import { HttpClient, isRetryable, type FetchLike } from './http.js';
import * as shared from './shared.js';
import type {
  ContextResponse,
  CreateTripInput,
  ElevationProfile,
  ElevationProfileInput,
  ElevationResponse,
  ElevationUnits,
  GeoEvent,
  LatLng,
  Metadata,
  PlaceWithDistance,
  SearchPlacesParams,
  TrackInput,
  TrackResponse,
  TripResult,
  UpdateTripInput,
} from './types.js';

export { MapSocketError } from './errors.js';
export type * from './types.js';

/* ------------------------------------------------------------------ options */

export type LogLevel = 'none' | 'error' | 'warn' | 'info' | 'debug';
export type DesiredAccuracy = 'high' | 'medium' | 'low';
export type TrackingPreset = 'efficient' | 'responsive' | 'continuous';

export interface TrackingOptions {
  /** Start from a preset and override some of its values. */
  preset?: TrackingPreset;
  /** Send at most once per this many seconds. */
  desiredIntervalSeconds?: number;
  /** Don't send again until the user has moved this far (meters) since the last fix sent. */
  distanceFilterMeters?: number;
  desiredAccuracy?: DesiredAccuracy;
}

export interface ResolvedTrackingOptions {
  desiredIntervalSeconds: number;
  distanceFilterMeters: number;
  desiredAccuracy: DesiredAccuracy;
  /** After one `stopped: true` fix, send nothing more until the user moves. */
  stopWhenStationary: boolean;
}

/** The fixed presets every MapSocket client SDK offers. */
export const TRACKING_PRESETS: Readonly<Record<TrackingPreset, ResolvedTrackingOptions>> = Object.freeze({
  /** Low power: about every 15 minutes, only after a significant move. */
  efficient: { desiredIntervalSeconds: 900, distanceFilterMeters: 500, desiredAccuracy: 'low', stopWhenStationary: true },
  /** About every 2–3 minutes while moving; stops sending while stationary. */
  responsive: { desiredIntervalSeconds: 150, distanceFilterMeters: 100, desiredAccuracy: 'medium', stopWhenStationary: true },
  /** About every 30 seconds, moving or not. */
  continuous: { desiredIntervalSeconds: 30, distanceFilterMeters: 0, desiredAccuracy: 'high', stopWhenStationary: false },
});

/** The part of `Storage` the tracker uses (localStorage by default). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The part of `navigator.geolocation` the tracker uses. */
export interface GeolocationLike {
  getCurrentPosition(success: PositionCallback, error?: PositionErrorCallback | null, options?: PositionOptions): void;
  watchPosition(success: PositionCallback, error?: PositionErrorCallback | null, options?: PositionOptions): number;
  clearWatch(id: number): void;
}

export interface InitializeOptions {
  /** Default `https://api.mapsocket.com`. */
  baseUrl?: string;
  /** Console logging. Default `warn`. */
  logLevel?: LogLevel;
  /** Per request. Default 10000. */
  timeoutMs?: number;
  /** Automatic retries (429 rate_limited, 502/503/504, network). Default 3. */
  maxRetries?: number;
  /** Default: the global fetch. */
  fetch?: FetchLike;
  /** Where userId, the tracking flag and the offline queue are kept. Default: localStorage (memory if unavailable). */
  storage?: StorageLike;
  /** Default: navigator.geolocation. */
  geolocation?: GeolocationLike;
}

/** A fix the tracker accepted and is about to send. */
export interface LocationUpdate {
  latitude: number;
  longitude: number;
  accuracy?: number;
  stopped: boolean;
  foreground?: boolean;
  recordedAt: string;
}

export type TrackResult = TrackResponse;

export interface MapSocketListeners {
  /** Events fired by a track call (geofence entries, exits, trips…). */
  events: (events: GeoEvent[], result: TrackResponse) => void;
  /** Every fix the tracker accepted and sent (or queued). */
  location: (location: LocationUpdate) => void;
  /** Location, permission and network errors (also thrown by trackOnce). */
  error: (error: MapSocketError) => void;
}

/* ------------------------------------------------------------------ constants */

/** A fix older than this isn't sent. */
export const MAX_FIX_AGE_MS = 2 * 60 * 1000;
/** A fix less accurate than this isn't sent. */
export const MAX_ACCURACY_METERS = 1000;
/** At most this many failed track calls are kept; the oldest go first. */
export const MAX_QUEUE = 50;
/** Moved less than this since the last fix sent: stationary. */
const STATIONARY_METERS = 50;
const MIN_INTERVAL_SECONDS = 5;

const KEYS = {
  userId: 'mapsocket.userId',
  deviceId: 'mapsocket.deviceId',
  description: 'mapsocket.description',
  metadata: 'mapsocket.metadata',
  tracking: 'mapsocket.tracking',
  queue: 'mapsocket.queue',
} as const;

const LEVELS: Record<LogLevel, number> = { none: 0, error: 1, warn: 2, info: 3, debug: 4 };

/* ------------------------------------------------------------------ helpers */

function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function defaultStorage(): StorageLike {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (ls) {
      const probe = '__mapsocket_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    /* blocked (privacy mode, sandboxed iframe): fall through */
  }
  return memoryStorage();
}

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'web-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Great-circle distance in meters. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_008.8;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function resolveTrackingOptions(options: TrackingPreset | TrackingOptions = 'responsive'): ResolvedTrackingOptions {
  const o: TrackingOptions = typeof options === 'string' ? { preset: options } : options;
  if (o.preset !== undefined && !(o.preset in TRACKING_PRESETS)) {
    throw new MapSocketError(0, 'invalid_options', `Unknown tracking preset "${o.preset}" (efficient, responsive, continuous)`);
  }
  const base = TRACKING_PRESETS[o.preset ?? 'responsive'];
  return {
    desiredIntervalSeconds: Math.max(MIN_INTERVAL_SECONDS, o.desiredIntervalSeconds ?? base.desiredIntervalSeconds),
    distanceFilterMeters: Math.max(0, o.distanceFilterMeters ?? base.distanceFilterMeters),
    desiredAccuracy: o.desiredAccuracy ?? base.desiredAccuracy,
    stopWhenStationary: base.stopWhenStationary,
  };
}

function positionOptions(accuracy: DesiredAccuracy): PositionOptions {
  switch (accuracy) {
    case 'high':
      return { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 };
    case 'medium':
      return { enableHighAccuracy: false, maximumAge: 15_000, timeout: 30_000 };
    default:
      return { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 };
  }
}

function geolocationError(e: GeolocationPositionError | { code?: number; message?: string }): MapSocketError {
  if (e?.code === 1) {
    return new MapSocketError(0, 'location_permission_denied', e.message || 'Location permission was denied');
  }
  return new MapSocketError(0, 'location_unavailable', e?.message || 'Location is unavailable');
}

function detectOS(): string | undefined {
  const nav = (globalThis as { navigator?: { userAgent?: string; userAgentData?: { platform?: string } } }).navigator;
  const uaPlatform = nav?.userAgentData?.platform;
  const ua = nav?.userAgent ?? '';
  let m: RegExpExecArray | null;
  if ((m = /Android (\d+(?:\.\d+)?)/.exec(ua))) return `Android ${m[1]}`;
  if ((m = /(?:iPhone|CPU) OS (\d+)_(\d+)/.exec(ua))) return `iOS ${m[1]}.${m[2]}`;
  if (/iPad|iPhone|iPod/.test(ua)) return 'iOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if ((m = /Mac OS X (\d+)[._](\d+)/.exec(ua))) return `macOS ${m[1]}.${m[2]}`;
  if (/Windows/.test(ua)) return 'Windows';
  if (/Linux/.test(ua)) return 'Linux';
  return uaPlatform || undefined;
}

/** `navigator.webdriver` (true when automation drives the browser), or undefined outside a browser. */
function isWebdriver(): boolean | undefined {
  const nav = (globalThis as { navigator?: { webdriver?: unknown } }).navigator;
  return typeof nav?.webdriver === 'boolean' ? nav.webdriver : undefined;
}

/**
 * The browser's IANA time zone (`Intl`), or undefined when it doesn't report a usable one. `Etc/Unknown` (what some
 * engines answer when they can't tell) and names over the API's 64 characters are left out.
 */
function detectTimeZone(): string | undefined {
  try {
    const tz: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz !== 'string' || tz === '' || tz.length > 64 || tz === 'Etc/Unknown') return undefined;
    return tz;
  } catch {
    return undefined;
  }
}

function isForeground(): boolean | undefined {
  const doc = (globalThis as { document?: { visibilityState?: string } }).document;
  return doc?.visibilityState === undefined ? undefined : doc.visibilityState === 'visible';
}

interface LastSent extends LatLng {
  at: number;
  stopped: boolean;
}

/* ------------------------------------------------------------------ tracker */

/**
 * The browser tracker. Use the shared `MapSocket` instance, or `new MapSocketBrowser()` for more than one.
 * Only publishable keys (`pk_live_…`) are accepted.
 */
export class MapSocketBrowser {
  private http: HttpClient | null = null;
  private storage: StorageLike = memoryStorage();
  private geolocation: GeolocationLike | undefined;
  private logLevel: LogLevel = 'warn';
  private watchId: number | null = null;
  private tracking: ResolvedTrackingOptions | null = null;
  private lastSent: LastSent | null = null;
  private sendChain: Promise<unknown> = Promise.resolve();
  private flushing: Promise<boolean> | null = null;
  private onlineHandler: (() => void) | null = null;
  private readonly emitted = new WeakSet<object>();
  private readonly listeners: { [K in keyof MapSocketListeners]: Set<MapSocketListeners[K]> } = {
    events: new Set(),
    location: new Set(),
    error: new Set(),
  };

  /** Set the publishable key. Resumes tracking if it was on when the page was last open. */
  initialize(publishableKey: string, options: InitializeOptions = {}): void {
    const key = (publishableKey ?? '').trim();
    if (key.startsWith('sk_')) {
      throw new MapSocketError(0, 'secret_key_not_allowed', SECRET_KEY_IN_APP_MESSAGE);
    }
    if (!key.startsWith('pk_')) {
      throw new MapSocketError(0, 'invalid_options', 'MapSocket.initialize needs a publishable key (pk_live_…)');
    }
    if (this.watchId !== null) this.clearWatch();
    this.logLevel = options.logLevel ?? 'warn';
    this.storage = options.storage ?? defaultStorage();
    this.geolocation =
      options.geolocation ?? (globalThis as { navigator?: { geolocation?: GeolocationLike } }).navigator?.geolocation;
    this.http = new HttpClient({
      apiKey: key,
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      fetch: options.fetch,
      platform: 'browser',
    });
    this.lastSent = null;

    const win = globalThis as { addEventListener?: (t: string, h: () => void) => void; removeEventListener?: (t: string, h: () => void) => void };
    if (this.onlineHandler) win.removeEventListener?.('online', this.onlineHandler);
    this.onlineHandler = () => void this.flushQueue().catch(() => undefined);
    win.addEventListener?.('online', this.onlineHandler);

    const saved = this.readJson<ResolvedTrackingOptions>(KEYS.tracking);
    if (saved && this.getUserId()) {
      try {
        this.watch(saved);
        this.log('info', 'Resumed tracking');
      } catch (e) {
        this.emitError(e);
      }
    }
    if (this.queueLength() > 0) void this.flushQueue().catch(() => undefined);
  }

  /* ---------------- identity ---------------- */

  /** Your id for this user (1–128 characters). Required before tracking; kept across reloads. `null` clears it. */
  setUserId(userId: string | null): void {
    if (userId === null) {
      this.storage.removeItem(KEYS.userId);
      return;
    }
    if (typeof userId !== 'string' || userId.length < 1 || userId.length > 128) {
      throw new MapSocketError(0, 'invalid_request', 'userId must be 1–128 characters');
    }
    this.storage.setItem(KEYS.userId, userId);
  }

  getUserId(): string | null {
    return this.storage.getItem(KEYS.userId);
  }

  /** A description sent with every location (max 256 characters). `null` clears it. */
  setDescription(description: string | null): void {
    if (description === null) this.storage.removeItem(KEYS.description);
    else this.storage.setItem(KEYS.description, description);
  }

  getDescription(): string | null {
    return this.storage.getItem(KEYS.description);
  }

  /** Metadata sent with every location (up to 32 keys). `null` clears it. */
  setMetadata(metadata: Metadata | null): void {
    if (metadata === null) this.storage.removeItem(KEYS.metadata);
    else this.storage.setItem(KEYS.metadata, JSON.stringify(metadata));
  }

  getMetadata(): Metadata | null {
    return this.readJson<Metadata>(KEYS.metadata);
  }

  /** A random id for this browser, kept in storage and sent as `deviceId`. */
  getDeviceId(): string {
    let id = this.storage.getItem(KEYS.deviceId);
    if (!id) {
      id = randomId();
      this.storage.setItem(KEYS.deviceId, id);
    }
    return id;
  }

  /* ---------------- tracking ---------------- */

  /** Get one location now and send it (`POST /v1/track`). Resolves with the API's answer, including events. */
  async trackOnce(options: { desiredAccuracy?: DesiredAccuracy } = {}): Promise<TrackResult> {
    try {
      this.requireReady();
      const pos = await this.currentPosition(options.desiredAccuracy ?? 'high');
      const problem = this.unusable(pos);
      if (problem) throw new MapSocketError(0, 'location_unusable', problem);
      const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      const speed = pos.coords.speed;
      const stopped =
        typeof speed === 'number' && Number.isFinite(speed)
          ? speed < 0.5
          : this.lastSent !== null &&
            pos.timestamp - this.lastSent.at < 10 * 60 * 1000 &&
            distanceMeters(this.lastSent, here) < STATIONARY_METERS;
      return await this.sendFix(pos, stopped);
    } catch (e) {
      throw this.emitError(e);
    }
  }

  /**
   * Track in the background of the page with `watchPosition`: a preset name (`efficient`, `responsive`,
   * `continuous`) or custom options. Kept across reloads: `initialize` resumes it.
   *
   * Browsers only deliver positions while the page is open (and often only while it's visible).
   */
  startTracking(options: TrackingPreset | TrackingOptions = 'responsive'): void {
    this.requireReady();
    const resolved = resolveTrackingOptions(options);
    this.watch(resolved);
    this.storage.setItem(KEYS.tracking, JSON.stringify(resolved));
    this.log('info', 'Tracking started', resolved);
  }

  stopTracking(): void {
    this.clearWatch();
    this.storage.removeItem(KEYS.tracking);
    this.log('info', 'Tracking stopped');
  }

  isTracking(): boolean {
    return this.watchId !== null;
  }

  /* ---------------- listeners ---------------- */

  /** Listen for `events`, `location` or `error`. Returns a function that removes the listener. */
  on<K extends keyof MapSocketListeners>(type: K, listener: MapSocketListeners[K]): () => void {
    this.listeners[type].add(listener);
    return () => this.off(type, listener);
  }

  off<K extends keyof MapSocketListeners>(type: K, listener: MapSocketListeners[K]): void {
    this.listeners[type].delete(listener);
  }

  /* ---------------- other publishable-key calls ---------------- */

  /** `GET /v1/context`: geofences, place, country and state at a point. */
  getContext(latitude: number, longitude: number): Promise<ContextResponse> {
    return shared.getContext(this.requireInit(), { latitude, longitude });
  }

  /** `GET /v1/search/places`: places near a point. */
  searchPlaces(params: SearchPlacesParams): Promise<PlaceWithDistance[]> {
    return shared.searchPlaces(this.requireInit(), params);
  }

  /** `GET /v1/elevation`: ground elevation at 1–100 points. */
  getElevation(points: LatLng[], units?: ElevationUnits): Promise<ElevationResponse> {
    return shared.getElevation(this.requireInit(), points, { units });
  }

  /** `POST /v1/elevation/profile`: an elevation profile along a GeoJSON LineString or an encoded polyline. */
  getElevationProfile(input: ElevationProfileInput): Promise<ElevationProfile> {
    return shared.getElevationProfile(this.requireInit(), input);
  }

  /**
   * `POST /v1/trips` for the current user (or `userId` if given), to one destination. Trips with stops, and a trip's
   * `externalProjectId` / `externalTaskId`, need a secret key: start those from your server. Restarting (reusing the
   * `externalId` of) such a trip from here is a 403 `secret_key_required` too.
   */
  startTrip(
    input: Omit<CreateTripInput, 'userId' | 'stops' | 'externalProjectId' | 'externalTaskId'> & { userId?: string },
  ): Promise<TripResult> {
    const http = this.requireInit();
    const userId = input.userId ?? this.requireUserId();
    return shared.createTrip(http, { ...input, userId });
  }

  /** `PATCH /v1/trips/{id}`. */
  updateTrip(id: string, input: UpdateTripInput): Promise<TripResult> {
    return shared.updateTrip(this.requireInit(), id, input);
  }

  /* ---------------- offline queue ---------------- */

  /** Track calls waiting to be sent again. */
  queueLength(): number {
    return this.readQueue().length;
  }

  /**
   * Send queued track calls, oldest first, with their original `recordedAt`. Stops at the first one that fails for a
   * retryable reason (still offline); drops ones the API rejects (4xx). Resolves true when the queue is empty.
   */
  flushQueue(): Promise<boolean> {
    if (!this.http) return Promise.resolve(this.queueLength() === 0);
    if (!this.flushing) {
      this.flushing = this.runFlush().finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async runFlush(): Promise<boolean> {
    const http = this.requireInit();
    for (;;) {
      const queue = this.readQueue();
      const item = queue[0];
      if (!item) return true;
      try {
        const res = await shared.track(http, item);
        this.dropQueueHead(item);
        this.emitEvents(res);
      } catch (e) {
        if (e instanceof MapSocketError && isRetryable(e)) {
          this.log('debug', 'Queue replay paused', e.message);
          return false;
        }
        this.log('warn', 'Dropping a queued location the API rejected', e);
        this.dropQueueHead(item);
      }
    }
  }

  private readQueue(): TrackInput[] {
    const q = this.readJson<TrackInput[]>(KEYS.queue);
    return Array.isArray(q) ? q : [];
  }

  private writeQueue(q: TrackInput[]): void {
    if (q.length === 0) this.storage.removeItem(KEYS.queue);
    else this.storage.setItem(KEYS.queue, JSON.stringify(q));
  }

  private enqueue(input: TrackInput): void {
    const q = this.readQueue();
    q.push(input);
    while (q.length > MAX_QUEUE) q.shift();
    this.writeQueue(q);
  }

  private dropQueueHead(item: TrackInput): void {
    const q = this.readQueue();
    if (q[0] && q[0].recordedAt === item.recordedAt && q[0].userId === item.userId) q.shift();
    this.writeQueue(q);
  }

  /* ---------------- internals ---------------- */

  private requireInit(): HttpClient {
    if (!this.http) {
      throw new MapSocketError(0, 'not_initialized', 'Call MapSocket.initialize(publishableKey) first');
    }
    return this.http;
  }

  private requireUserId(): string {
    const id = this.getUserId();
    if (!id) throw new MapSocketError(0, 'missing_user_id', 'Call MapSocket.setUserId(id) before tracking');
    return id;
  }

  private requireReady(): HttpClient {
    const http = this.requireInit();
    this.requireUserId();
    if (!this.geolocation) {
      throw new MapSocketError(0, 'location_unavailable', 'This browser has no geolocation API');
    }
    return http;
  }

  private currentPosition(accuracy: DesiredAccuracy): Promise<GeolocationPosition> {
    const geo = this.geolocation!;
    return new Promise((resolve, reject) => {
      geo.getCurrentPosition(resolve, (e) => reject(geolocationError(e)), positionOptions(accuracy));
    });
  }

  /** Why a fix shouldn't be sent, or null. */
  private unusable(pos: GeolocationPosition): string | null {
    const age = Date.now() - pos.timestamp;
    if (age > MAX_FIX_AGE_MS) return `Location fix is ${Math.round(age / 1000)}s old (max ${MAX_FIX_AGE_MS / 1000}s)`;
    if (pos.coords.accuracy > MAX_ACCURACY_METERS) {
      return `Location accuracy ${Math.round(pos.coords.accuracy)} m is worse than ${MAX_ACCURACY_METERS} m`;
    }
    return null;
  }

  private watch(options: ResolvedTrackingOptions): void {
    const geo = this.geolocation;
    if (!geo) throw new MapSocketError(0, 'location_unavailable', 'This browser has no geolocation API');
    this.clearWatch();
    this.tracking = options;
    this.watchId = geo.watchPosition(
      (pos) => this.onWatchPosition(pos),
      (err) => {
        const e = geolocationError(err);
        this.emitError(e);
        if (e.code === 'location_permission_denied') this.stopTracking();
      },
      positionOptions(options.desiredAccuracy),
    );
  }

  private clearWatch(): void {
    if (this.watchId !== null) this.geolocation?.clearWatch(this.watchId);
    this.watchId = null;
    this.tracking = null;
  }

  private onWatchPosition(pos: GeolocationPosition): void {
    const opts = this.tracking;
    if (!opts || !this.getUserId()) return;
    const problem = this.unusable(pos);
    if (problem) {
      this.log('debug', 'Skipping fix:', problem);
      return;
    }
    const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    const last = this.lastSent;
    let stopped = false;
    if (last) {
      if ((pos.timestamp - last.at) / 1000 < opts.desiredIntervalSeconds) return;
      const moved = distanceMeters(last, here);
      const stationary = moved < Math.max(STATIONARY_METERS, Math.min(pos.coords.accuracy, 100));
      if (stationary) {
        if (opts.stopWhenStationary && last.stopped) return;
        stopped = true;
      } else if (moved < opts.distanceFilterMeters) {
        return;
      }
    }
    void this.sendFix(pos, stopped).catch(() => undefined);
  }

  private buildPayload(pos: GeolocationPosition, stopped: boolean): TrackInput {
    const input: TrackInput = {
      userId: this.requireUserId(),
      deviceId: this.getDeviceId(),
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      stopped,
      deviceType: 'Web',
      recordedAt: new Date(pos.timestamp).toISOString(),
    };
    const foreground = isForeground();
    if (foreground !== undefined) input.foreground = foreground;
    // Browsers report null (or NaN for the heading while stationary) when they don't know.
    const { speed, heading } = pos.coords;
    if (typeof speed === 'number' && Number.isFinite(speed) && speed >= 0) input.speed = speed;
    if (typeof heading === 'number' && Number.isFinite(heading)) input.course = heading;
    const webdriver = isWebdriver();
    if (webdriver !== undefined) input.webdriver = webdriver;
    const os = detectOS();
    if (os) input.deviceOS = os.slice(0, 64);
    const timeZone = detectTimeZone();
    if (timeZone) input.timeZone = timeZone;
    const description = this.getDescription();
    if (description) input.description = description;
    const metadata = this.getMetadata();
    if (metadata) input.metadata = metadata;
    return input;
  }

  /** Serialize sends so locations reach the API in the order they were recorded. */
  private sendFix(pos: GeolocationPosition, stopped: boolean): Promise<TrackResponse> {
    const payload = this.buildPayload(pos, stopped);
    this.lastSent = { latitude: payload.latitude, longitude: payload.longitude, at: pos.timestamp, stopped };
    this.emit('location', {
      latitude: payload.latitude,
      longitude: payload.longitude,
      accuracy: payload.accuracy,
      stopped,
      foreground: payload.foreground,
      recordedAt: payload.recordedAt as string,
    });
    const run = this.sendChain.then(() => this.send(payload));
    this.sendChain = run.catch(() => undefined);
    return run;
  }

  private async send(payload: TrackInput): Promise<TrackResponse> {
    const http = this.requireInit();
    const drained = await this.flushQueue();
    if (!drained) {
      // Still offline: keep order by queueing behind the older ones.
      this.enqueue(payload);
      throw this.emitError(new MapSocketError(0, 'network_error', 'Offline: location queued for later'));
    }
    try {
      const res = await shared.track(http, payload);
      this.emitEvents(res);
      return res;
    } catch (e) {
      if (e instanceof MapSocketError && isRetryable(e)) {
        this.enqueue(payload);
        this.log('info', 'Location queued after a failed send', e.message);
      }
      throw this.emitError(e);
    }
  }

  private emitEvents(res: TrackResponse): void {
    if (res.events.length > 0) this.emit('events', res.events, res);
  }

  private emit<K extends keyof MapSocketListeners>(type: K, ...args: Parameters<MapSocketListeners[K]>): void {
    for (const l of this.listeners[type]) {
      try {
        (l as (...a: unknown[]) => void)(...args);
      } catch (e) {
        this.log('error', `A "${type}" listener threw`, e);
      }
    }
  }

  /** Emit once per error object (errors pass through several layers), and return it as a MapSocketError. */
  private emitError(e: unknown): MapSocketError {
    const err =
      e instanceof MapSocketError
        ? e
        : new MapSocketError(0, 'unknown_error', e instanceof Error ? e.message : String(e), { cause: e });
    if (!this.emitted.has(err)) {
      this.emitted.add(err);
      this.log('warn', err.message);
      this.emit('error', err);
    }
    return err;
  }

  private readJson<T>(key: string): T | null {
    const raw = this.storage.getItem(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private log(level: Exclude<LogLevel, 'none'>, ...args: unknown[]): void {
    if (LEVELS[level] > LEVELS[this.logLevel]) return;
    if (typeof console === 'undefined') return;
    console[level]('[MapSocket]', ...args);
  }
}

/** The shared tracker: `MapSocket.initialize('pk_live_…')`. */
export const MapSocket: MapSocketBrowser = new MapSocketBrowser();
