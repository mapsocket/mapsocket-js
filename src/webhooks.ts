import { WebhookVerificationError } from './errors.js';
import type { WebhookEvent } from './types.js';

export { WebhookVerificationError } from './errors.js';
export type { WebhookEvent } from './types.js';

/** Default for `toleranceSeconds`: how old (or how far in the future) a signature's timestamp may be. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

/** Header names MapSocket sends with each delivery (lowercase, as Node and fetch expose them). */
export const SIGNATURE_HEADER = 'mapsocket-signature';
export const EVENT_HEADER = 'mapsocket-event';

const encoder = new TextEncoder();

type NodeCrypto = {
  createHmac(alg: string, key: string | Uint8Array): { update(data: Uint8Array): { digest(enc: 'hex'): string } };
};

/** node:crypto without importing it, so this module also loads in browsers, Workers and Deno. */
function nodeCrypto(): NodeCrypto | undefined {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  try {
    const mod = proc?.getBuiltinModule?.('node:crypto') as NodeCrypto | undefined;
    return mod && typeof mod.createHmac === 'function' ? mod : undefined;
  } catch {
    return undefined;
  }
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** hex(HMAC-SHA256(secret, data)) with node:crypto when available, else WebCrypto. */
export async function hmacSha256Hex(secret: string, data: Uint8Array): Promise<string> {
  const node = nodeCrypto();
  if (node) return node.createHmac('sha256', secret).update(data).digest('hex');
  const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (!subtle) {
    throw new Error('No HMAC implementation: needs node:crypto or WebCrypto (crypto.subtle).');
  }
  const key = await subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await subtle.sign('HMAC', key, data as BufferSource));
}

/** Compare two strings without returning early on the first difference. */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function parseHeader(header: string): { t: number; v1: string[] } {
  let t = NaN;
  const v1: string[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't' && /^\d+$/.test(v)) t = Number(v);
    else if (k === 'v1' && v) v1.push(v.toLowerCase());
  }
  return { t, v1 };
}

function bodyBytes(raw: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof raw === 'string') return encoder.encode(raw);
  if (raw instanceof Uint8Array) return raw;
  return new Uint8Array(raw);
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export interface VerifyWebhookOptions {
  /** Override "now" (unix seconds), for tests. */
  now?: number;
}

/**
 * Verify a MapSocket webhook delivery and return the parsed event.
 *
 * Pass the raw request body exactly as received (string, Buffer or Uint8Array: not a re-serialized object), the
 * `MapSocket-Signature` header and the webhook's signing secret. Throws `WebhookVerificationError` (a
 * `MapSocketError`) when the header is missing or malformed, the signature doesn't match, or its timestamp is more
 * than `toleranceSeconds` away from now.
 *
 * Header format: `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`.
 */
export async function verifyWebhook<T = WebhookEvent>(
  rawBody: string | Uint8Array | ArrayBuffer,
  signatureHeader: string | readonly string[] | null | undefined,
  secret: string,
  toleranceSeconds: number = DEFAULT_TOLERANCE_SECONDS,
  options: VerifyWebhookOptions = {},
): Promise<T> {
  const header = Array.isArray(signatureHeader) ? signatureHeader[0] : (signatureHeader as string | null | undefined);
  if (!header) {
    throw new WebhookVerificationError('missing_signature', 'Missing MapSocket-Signature header');
  }
  if (!secret) {
    throw new WebhookVerificationError('invalid_signature', 'No webhook secret given');
  }
  const { t, v1 } = parseHeader(header);
  if (!Number.isFinite(t) || v1.length === 0) {
    throw new WebhookVerificationError('invalid_signature', 'Malformed MapSocket-Signature header: expected t=…,v1=…');
  }

  const body = bodyBytes(rawBody);
  const expected = await hmacSha256Hex(secret, concat(encoder.encode(`${t}.`), body));
  // Check every v1 (there may be several while a secret is being rotated) without stopping at the first match.
  let ok = false;
  for (const sig of v1) ok = timingSafeEqual(sig, expected) || ok;
  if (!ok) {
    throw new WebhookVerificationError('invalid_signature', 'MapSocket webhook signature does not match');
  }

  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (toleranceSeconds > 0 && Math.abs(now - t) > toleranceSeconds) {
    throw new WebhookVerificationError(
      'signature_expired',
      `MapSocket webhook timestamp is outside the ${toleranceSeconds}s tolerance`,
    );
  }

  try {
    return JSON.parse(new TextDecoder().decode(body)) as T;
  } catch {
    throw new WebhookVerificationError('invalid_payload', 'MapSocket webhook body is not valid JSON');
  }
}

/** Build a `MapSocket-Signature` header for a body, e.g. to test your webhook handler. */
export async function signWebhookPayload(
  rawBody: string | Uint8Array,
  secret: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const v1 = await hmacSha256Hex(secret, concat(encoder.encode(`${timestamp}.`), bodyBytes(rawBody)));
  return `t=${timestamp},v1=${v1}`;
}
