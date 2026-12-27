import { MapSocketError } from './errors.js';
import { VERSION } from './version.js';
import type { DateInput, LatLng } from './types.js';

export const DEFAULT_BASE_URL = 'https://api.mapsocket.com';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RETRIES = 3;
/** Backoff before retry n (0-based) is up to BASE * 2^n, capped at MAX, with jitter. */
const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 8_000;
/** A Retry-After longer than this isn't waited out: the error is thrown so the caller can decide. */
const MAX_RETRY_AFTER_MS = 60_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** A query parameter sent once per value (`?filter=a&filter=b`), where a plain array is comma-joined. */
export class Repeated {
  constructor(readonly values: readonly string[]) {}
}

export type QueryValue = string | number | boolean | Date | null | undefined | readonly (string | number)[] | Repeated;
export type Query = Record<string, QueryValue>;

export interface HttpClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetch?: FetchLike;
  /** `mapsocket-<platform>`; the version is appended. Not sent from browsers (they forbid it, and CORS would too). */
  platform?: string;
}

export interface RequestOptions {
  query?: Query;
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as it is, instead of `body`: a file's bytes or text, or a stream (sent with `duplex: 'half'`). */
  rawBody?: string | Blob | ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>;
  /** Content-Type for `rawBody`. Default `application/octet-stream`. */
  contentType?: string;
  /** Sent as multipart/form-data, instead of `body`; fetch sets the Content-Type and its boundary. */
  formData?: FormData;
  /** Retries for this request, instead of the client's `maxRetries` (0 for a body that can't be sent twice). */
  maxRetries?: number;
  /** API error codes not retried even on a status that otherwise is (a 502 or 503 that is the API's own answer). */
  noRetryCodes?: readonly string[];
  /** This request's timeout per attempt, instead of the client's. */
  timeoutMs?: number;
  /**
   * `false` for requests that aren't safe to send twice (creates, imports): retried only when the API turned them away
   * before doing anything (429 `rate_limited`), never after a timeout or a 5xx that may have come after the work.
   */
  idempotent?: boolean;
}

/** True in a browser page or worker (not in Node, Deno, Bun or edge runtimes that merely define `navigator`). */
export function isBrowser(): boolean {
  const g = globalThis as { window?: { document?: unknown }; document?: unknown; importScripts?: unknown };
  return (typeof g.window === 'object' && typeof g.window?.document === 'object') || typeof g.importScripts === 'function';
}

function detectPlatform(): string {
  const g = globalThis as { process?: { versions?: { node?: string; bun?: string } }; Deno?: unknown };
  if (g.process?.versions?.bun) return 'bun';
  if (g.Deno) return 'deno';
  if (g.process?.versions?.node) return 'node';
  return 'js';
}

export function formatLatLng(p: LatLng): string {
  return `${p.latitude},${p.longitude}`;
}

export function toIso(d: DateInput): string {
  return d instanceof Date ? d.toISOString() : d;
}

/**
 * `?a=1&b=x,y`: arrays are comma-joined, `Repeated` values are sent once each, Dates become ISO strings,
 * undefined/null/empty arrays are left out.
 */
export function encodeQuery(query: Query | undefined): string {
  if (!query) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    if (v instanceof Repeated) {
      for (const one of v.values) parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(one)}`);
      continue;
    }
    let s: string;
    if (Array.isArray(v)) {
      if (v.length === 0) continue;
      s = v.join(',');
    } else if (v instanceof Date) {
      s = v.toISOString();
    } else {
      s = String(v);
    }
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(s)}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * One escaped path segment. `.` and `..` are refused: URLs resolve them (escaped or not), so `/features/..` would
 * reach the dataset itself.
 */
export function seg(s: string): string {
  if (s === '.' || s === '..') {
    throw new MapSocketError(0, 'invalid_request', `"${s}" can't be used in a URL path`);
  }
  return encodeURIComponent(s);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'invalid_key';
    case 402:
      return 'plan_limit';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    default:
      return status >= 500 ? 'server_error' : `http_${status}`;
  }
}

/** Seconds from a Retry-After header (delta-seconds or an HTTP date). */
function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value.trim());
  if (Number.isFinite(n) && n >= 0) return n;
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, Math.ceil((at - Date.now()) / 1000));
  return undefined;
}

export function isRetryable(e: MapSocketError): boolean {
  if (e.status === 429) return e.code === 'rate_limited';
  if (e.status === 502 || e.status === 503 || e.status === 504) return true;
  return e.status === 0 && (e.code === 'network_error' || e.code === 'timeout');
}

/** The HTTP layer shared by every entry point: auth, JSON, timeouts, error mapping and retries. */
export class HttpClient {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;
  private readonly userAgent: string | null;

  constructor(options: HttpClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '').replace(/\/v1$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
    const custom = options.fetch;
    this.fetchImpl = (input, init) => {
      const f = custom ?? (globalThis.fetch as FetchLike | undefined);
      if (!f) {
        throw new MapSocketError(0, 'network_error', 'No global fetch: use Node 20+ or pass `fetch` in the options.');
      }
      return f(input, init);
    };
    this.userAgent = isBrowser() ? null : `mapsocket-${options.platform ?? detectPlatform()}/${VERSION}`;
  }

  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    return this.withRetries(options, () => this.send<T>(method, path, options));
  }

  /**
   * For files: the response itself once its headers are in, its body unread (the timeout covers the headers only).
   * Error responses are read and thrown as `MapSocketError`, and retried like `request`.
   */
  async requestRaw(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    return this.withRetries(options, async () => (await this.fetchResponse(method, path, options, '*/*', false)).res);
  }

  private async withRetries<R>(options: RequestOptions, attemptOnce: () => Promise<R>): Promise<R> {
    const maxRetries = Math.max(0, options.maxRetries ?? this.maxRetries);
    for (let attempt = 0; ; attempt++) {
      try {
        return await attemptOnce();
      } catch (e) {
        if (!(e instanceof MapSocketError) || !isRetryable(e) || attempt >= maxRetries) throw e;
        if (options.noRetryCodes?.includes(e.code)) throw e;
        if (options.idempotent === false && !(e.status === 429 && e.code === 'rate_limited')) throw e;
        const delay = this.retryDelay(attempt, e.retryAfter);
        if (delay === null) throw e;
        await sleep(delay);
      }
    }
  }

  /** Retry-After wins when the API sent it; otherwise exponential backoff with jitter. null: don't retry. */
  private retryDelay(attempt: number, retryAfter: number | undefined): number | null {
    if (retryAfter !== undefined) {
      const ms = retryAfter * 1000;
      return ms > MAX_RETRY_AFTER_MS ? null : ms;
    }
    const cap = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
    return cap / 2 + Math.random() * (cap / 2);
  }

  private async send<T>(method: string, path: string, options: RequestOptions): Promise<T> {
    const { res, text } = await this.fetchResponse(method, path, options, 'application/json', true);
    if (res.status === 204 || !text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch (e) {
      throw new MapSocketError(res.status, 'invalid_response', 'MapSocket returned a response that is not JSON', { cause: e });
    }
  }

  /** One attempt. An error response is read and thrown; a good one is read too when `readBody`, else left unread. */
  private async fetchResponse(
    method: string,
    path: string,
    options: RequestOptions,
    accept: string,
    readBody: boolean,
  ): Promise<{ res: Response; text: string | null }> {
    const url = `${this.baseUrl}${path}${encodeQuery(options.query)}`;
    const headers: Record<string, string> = {
      Authorization: this.apiKey,
      Accept: accept,
    };
    if (this.userAgent) headers['User-Agent'] = this.userAgent;
    let body: BodyInit | undefined;
    let duplex: 'half' | undefined;
    if (options.formData !== undefined) {
      body = options.formData;
    } else if (options.rawBody !== undefined) {
      headers['Content-Type'] = options.contentType ?? 'application/octet-stream';
      body = options.rawBody as BodyInit;
      // fetch needs this for a stream body (Node, and browsers that can stream uploads).
      if (typeof ReadableStream !== 'undefined' && options.rawBody instanceof ReadableStream) duplex = 'half';
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let res: Response;
    let text: string | null = null;
    try {
      const init: RequestInit & { duplex?: 'half' } = { method, headers, body, signal: controller.signal };
      if (duplex) init.duplex = duplex;
      res = await this.fetchImpl(url, init);
      if (readBody || !res.ok) text = await res.text();
    } catch (e) {
      if (e instanceof MapSocketError) throw e;
      if (timedOut) {
        throw new MapSocketError(0, 'timeout', `MapSocket request timed out after ${timeoutMs} ms`, { cause: e });
      }
      const detail = e instanceof Error ? e.message : String(e);
      throw new MapSocketError(0, 'network_error', `Couldn't reach MapSocket: ${detail}`, { cause: e });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) throw errorFromResponse(res, text ?? '');
    return { res, text };
  }
}

function errorFromResponse(res: Response, text: string): MapSocketError {
  let code = codeForStatus(res.status);
  let message = text.trim().slice(0, 500) || `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as { error?: { code?: unknown; message?: unknown } };
    if (parsed && typeof parsed.error === 'object' && parsed.error) {
      if (typeof parsed.error.code === 'string') code = parsed.error.code;
      if (typeof parsed.error.message === 'string') message = parsed.error.message;
    }
  } catch {
    /* not JSON: keep the status-derived code */
  }
  let retryAfter = parseRetryAfter(res.headers.get('retry-after'));
  // Browsers can't read Retry-After across origins unless the API exposes it; its message carries the same number.
  if (retryAfter === undefined && res.status === 429 && code === 'rate_limited') {
    const m = /retry in (\d+)\s*s/i.exec(message);
    if (m?.[1]) retryAfter = Number(m[1]);
  }
  return new MapSocketError(res.status, code, message, retryAfter === undefined ? undefined : { retryAfter });
}
