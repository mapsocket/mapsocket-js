import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapSocketError } from '../src/index.js';
import { signWebhookPayload, verifyWebhook, WebhookVerificationError, type WebhookEvent } from '../src/webhooks.js';

const SECRET = 'whsec_example';
const NOW = 1_800_000_000;
const body = JSON.stringify({
  id: 'evt_1',
  type: 'user.entered_geofence',
  createdAt: '2027-01-15T08:00:00.000Z',
  projectId: 'p1',
  event: { id: 'e1', type: 'user.entered_geofence', userId: 'u1', createdAt: '2027-01-15T08:00:00.000Z' },
  user: { userId: 'u1' },
});

/** Exactly what the API does: t=<t>,v1=hex(HMAC-SHA256(secret, "<t>.<body>")). */
function sign(raw: string, t: number, secret = SECRET) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
}

afterEach(() => vi.restoreAllMocks());

describe('verifyWebhook', () => {
  it('returns the parsed event for a valid signature', async () => {
    const event = await verifyWebhook<WebhookEvent>(body, sign(body, NOW), SECRET, 300, { now: NOW + 10 });
    expect(event.type).toBe('user.entered_geofence');
    expect(event.event.userId).toBe('u1');
  });

  it('accepts a Buffer / Uint8Array body and a header array', async () => {
    const event = await verifyWebhook(Buffer.from(body), [sign(body, NOW)], SECRET, 300, { now: NOW });
    expect((event as WebhookEvent).id).toBe('evt_1');
  });

  it('matches the API test vector', async () => {
    // geo/webhooks.rs: sign_payload("whsec", r#"{"a":1}"#, 1700000000)
    const header = await signWebhookPayload('{"a":1}', 'whsec', 1_700_000_000);
    expect(header).toBe(sign('{"a":1}', 1_700_000_000, 'whsec'));
    await expect(verifyWebhook('{"a":1}', header, 'whsec', 300, { now: 1_700_000_000 })).resolves.toEqual({ a: 1 });
  });

  it('rejects a tampered body', async () => {
    const tampered = body.replace('u1', 'u2');
    const err = await verifyWebhook(tampered, sign(body, NOW), SECRET, 300, { now: NOW }).catch((e) => e);
    expect(err).toBeInstanceOf(WebhookVerificationError);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err.code).toBe('invalid_signature');
  });

  it('rejects the wrong secret and a tampered timestamp', async () => {
    await expect(verifyWebhook(body, sign(body, NOW, 'other'), SECRET, 300, { now: NOW })).rejects.toMatchObject({
      code: 'invalid_signature',
    });
    const forged = sign(body, NOW).replace(`t=${NOW}`, `t=${NOW + 1}`);
    await expect(verifyWebhook(body, forged, SECRET, 300, { now: NOW })).rejects.toMatchObject({ code: 'invalid_signature' });
  });

  it('rejects an expired (or future) timestamp', async () => {
    await expect(verifyWebhook(body, sign(body, NOW), SECRET, 300, { now: NOW + 301 })).rejects.toMatchObject({
      code: 'signature_expired',
    });
    await expect(verifyWebhook(body, sign(body, NOW), SECRET, 300, { now: NOW - 301 })).rejects.toMatchObject({
      code: 'signature_expired',
    });
    // A custom tolerance.
    await expect(verifyWebhook(body, sign(body, NOW), SECRET, 600, { now: NOW + 500 })).resolves.toBeTruthy();
  });

  it('uses the real clock by default', async () => {
    const t = Math.floor(Date.now() / 1000);
    await expect(verifyWebhook(body, sign(body, t), SECRET)).resolves.toBeTruthy();
    await expect(verifyWebhook(body, sign(body, t - 1000), SECRET)).rejects.toMatchObject({ code: 'signature_expired' });
  });

  it('rejects missing and malformed headers', async () => {
    await expect(verifyWebhook(body, undefined, SECRET)).rejects.toMatchObject({ code: 'missing_signature' });
    await expect(verifyWebhook(body, '', SECRET)).rejects.toMatchObject({ code: 'missing_signature' });
    await expect(verifyWebhook(body, 'v1=abc', SECRET)).rejects.toMatchObject({ code: 'invalid_signature' });
    await expect(verifyWebhook(body, `t=${NOW}`, SECRET)).rejects.toMatchObject({ code: 'invalid_signature' });
  });

  it('accepts any of several v1 signatures (secret rotation)', async () => {
    const good = sign(body, NOW).split(',')[1];
    const header = `t=${NOW},v1=${'0'.repeat(64)},${good}`;
    await expect(verifyWebhook(body, header, SECRET, 300, { now: NOW })).resolves.toBeTruthy();
  });

  it('falls back to WebCrypto when node:crypto is unavailable', async () => {
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined as never);
    const event = await verifyWebhook<WebhookEvent>(body, sign(body, NOW), SECRET, 300, { now: NOW });
    expect(event.id).toBe('evt_1');
    await expect(verifyWebhook(body + ' ', sign(body, NOW), SECRET, 300, { now: NOW })).rejects.toMatchObject({
      code: 'invalid_signature',
    });
    expect(process.getBuiltinModule).toHaveBeenCalled();
  });
});
