import { describe, expect, it } from 'vitest';
import { FRAUD_SIGNAL_CODES, GEO_EVENT_TYPES, MapSocket, MapSocketError, type FraudCheckResult, type PublicFraudState } from '../src/index.js';
import { apiError, json, mockFetch } from './helpers.js';

const BASE = 'https://api.mapsocket.com';

function client(fetch: ReturnType<typeof mockFetch>['fetch']) {
  return new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries: 0 });
}

const signal = {
  id: '0b6f0c4e-6a1d-4c1e-9d0b-2f7e3c1a9b10',
  userId: 'u 1',
  deviceId: null,
  code: 'fraud_teleport_pattern',
  weight: 50,
  data: { returnedWithinMeters: 120 },
  createdAt: '2026-12-20T10:00:00.000Z',
};

describe('fraud', () => {
  it('check posts a fix as track takes it, userId optional, and returns the score', async () => {
    const result: FraudCheckResult = {
      fraud: {
        passed: false,
        score: 85,
        level: 'high',
        signals: [{ code: 'fraud_automation', weight: 40, data: {} }],
        failureReasons: ['fraud_automation'],
        blocked: false,
        bypassed: false,
        mocked: false,
        jumped: false,
        inaccurate: false,
        countryNotAllowed: false,
        wouldSuppressEvents: false,
        wouldBlock: true,
        device: { platform: 'android', verdict: 'failed', attestedAt: '2026-12-25T09:00:00.000Z', expiresAt: '2026-12-26T09:00:00.000Z' },
      },
      country: { type: 'country', code: 'PT', name: 'Portugal', flag: null, allowed: true },
    };
    const m = mockFetch(json(200, result));
    const res = await client(m.fetch).fraud.check({
      latitude: 38.7,
      longitude: -9.1,
      accuracy: 5,
      speed: 1.4,
      course: 270,
      emulator: false,
      rooted: false,
      webdriver: true,
      ip: '203.0.113.7',
      timeZone: 'Europe/Lisbon',
      recordedAt: new Date(0),
    });
    expect(res).toEqual(result);
    expect(res.fraud.device?.verdict).toBe('failed');
    expect(m.calls[0]!.method).toBe('POST');
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/fraud/check`);
    expect(m.calls[0]!.body).toEqual({
      latitude: 38.7,
      longitude: -9.1,
      accuracy: 5,
      speed: 1.4,
      course: 270,
      emulator: false,
      rooted: false,
      webdriver: true,
      ip: '203.0.113.7',
      timeZone: 'Europe/Lisbon',
      recordedAt: '1970-01-01T00:00:00.000Z',
    });
  });

  it('check surfaces the paid-plan refusal as a MapSocketError', async () => {
    const m = mockFetch(apiError(402, 'plan_limit', 'Fraud rules need a paid plan'));
    const err = await client(m.fetch)
      .fraud.check({ userId: 'u1', latitude: 1, longitude: 2 })
      .catch((e) => e);
    expect(err).toBeInstanceOf(MapSocketError);
    expect(err).toMatchObject({ status: 402, code: 'plan_limit' });
  });

  it('getUser escapes the user id and returns state and signals', async () => {
    const m = mockFetch(
      json(200, { userId: 'u 1', fraud: { passed: true, score: 0, level: 'low', signals: [] }, signals: [signal] }),
      json(200, { userId: 'u2', fraud: { passed: true } }),
    );
    const fraud = client(m.fetch).fraud;
    const res = await fraud.getUser('u 1');
    expect(m.calls[0]!.method).toBe('GET');
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/fraud/users/u%201`);
    expect(res.fraud.level).toBe('low');
    expect(res.signals).toEqual([signal]);
    expect((await fraud.getUser('a/b')).signals).toEqual([]);
    expect(m.calls[1]!.url).toBe(`${BASE}/v1/fraud/users/a%2Fb`);
  });

  it('getUser refuses . and .. without calling the API', async () => {
    const m = mockFetch(json(200, {}));
    for (const id of ['.', '..']) {
      await expect(client(m.fetch).fraud.getUser(id)).rejects.toMatchObject({ code: 'invalid_request' });
    }
    expect(m.calls).toHaveLength(0);
  });

  it('listSignals sends the filters and unwraps the list', async () => {
    const m = mockFetch(json(200, { signals: [signal] }), json(200, {}));
    const fraud = client(m.fetch).fraud;
    expect(
      await fraud.listSignals({
        userId: 'u 1',
        code: 'fraud_teleport_pattern',
        since: new Date('2026-12-01T00:00:00Z'),
        before: signal.id,
        limit: 10,
      }),
    ).toEqual([signal]);
    expect(m.calls[0]!.method).toBe('GET');
    expect(m.calls[0]!.url).toBe(
      `${BASE}/v1/fraud/signals?userId=u%201&code=fraud_teleport_pattern&since=2026-12-01T00%3A00%3A00.000Z&before=${signal.id}&limit=10`,
    );
    expect(await fraud.listSignals()).toEqual([]);
    expect(m.calls[1]!.url).toBe(`${BASE}/v1/fraud/signals`);
  });

  it('track sends the device signals and returns score, level and signals on the user', async () => {
    const fraudState = {
      passed: true,
      bypassed: false,
      blocked: false,
      blockedUntil: null,
      mocked: false,
      jumped: false,
      inaccurate: false,
      countryNotAllowed: false,
      failureReasons: [],
      score: 30,
      level: 'medium',
      signals: [{ code: 'fraud_some_future_signal', weight: 30, data: {} }],
      device: { platform: 'ios', verdict: 'unknown', attestedAt: '2026-12-25T09:00:00.000Z', expiresAt: null },
      lastMockedAt: null,
      lastJumpedAt: null,
      lastInaccurateAt: null,
    };
    const m = mockFetch(json(200, { user: { userId: 'u1', fraud: fraudState }, events: [{ id: 'e1', type: 'user.failed_fraud_check' }], geofences: [] }));
    const res = await client(m.fetch).track({ userId: 'u1', latitude: 1, longitude: 2, speed: 0, course: 0, emulator: true, rooted: true, webdriver: false });
    expect(m.calls[0]!.body).toEqual({ userId: 'u1', latitude: 1, longitude: 2, speed: 0, course: 0, emulator: true, rooted: true, webdriver: false });
    expect(res.user?.fraud?.score).toBe(30);
    expect(res.user?.fraud?.level).toBe('medium');
    expect(res.user?.fraud?.signals?.[0]?.code).toBe('fraud_some_future_signal');
    expect(res.user?.fraud?.device).toEqual(fraudState.device);
    expect(res.events[0]!.type).toBe('user.failed_fraud_check');
  });

  it('knows the new event types and every signal code', () => {
    expect(GEO_EVENT_TYPES).toContain('user.failed_fraud_check');
    expect(GEO_EVENT_TYPES).toContain('user.blocked');
    expect(GEO_EVENT_TYPES).toContain('user.unblocked');
    expect(FRAUD_SIGNAL_CODES).toHaveLength(26);
    expect(FRAUD_SIGNAL_CODES).toContain('fraud_automation');
    expect(FRAUD_SIGNAL_CODES).toContain('fraud_ip_tor');
    expect(FRAUD_SIGNAL_CODES).toContain('fraud_ip_country_mismatch');
    for (const code of ['fraud_integrity_failed', 'fraud_attestation_failed', 'fraud_no_attestation', 'fraud_timezone_mismatch']) {
      expect(FRAUD_SIGNAL_CODES).toContain(code);
    }
  });

  it('track with a publishable key returns only passed and device, plus recordedAt', async () => {
    const device = { platform: 'android', verdict: 'passed', attestedAt: '2026-12-25T09:00:00.000Z', expiresAt: '2026-12-26T09:00:00.000Z' } as const;
    const user = {
      userId: 'u1',
      fraud: { passed: true, device },
      recordedAt: '2026-12-25T09:59:58.000Z',
      lastSeenAt: '2026-12-25T10:00:00.000Z',
    };
    const m = mockFetch(json(200, { user, events: [], geofences: [] }));
    const res = await new MapSocket({ publishableKey: 'pk_live_example', fetch: m.fetch, maxRetries: 0 }).track({
      userId: 'u1',
      latitude: 1,
      longitude: 2,
    });
    const fraud: PublicFraudState | undefined = res.user?.fraud;
    expect(fraud).toEqual({ passed: true, device });
    expect(res.user?.fraud?.score).toBeUndefined();
    expect(res.user?.fraud?.blocked).toBeUndefined();
    expect(res.user?.recordedAt).toBe(user.recordedAt);
  });

  it('track sends timeZone as given', async () => {
    const m = mockFetch(json(200, { events: [], geofences: [] }));
    await client(m.fetch).track({ userId: 'u1', latitude: 1, longitude: 2, timeZone: 'Asia/Karachi' });
    expect(m.calls[0]!.body).toEqual({ userId: 'u1', latitude: 1, longitude: 2, timeZone: 'Asia/Karachi' });
  });

  it('challenge posts the device and returns the nonce, with either key', async () => {
    const challenge = { nonce: 'n'.repeat(43), expiresAt: '2026-12-25T10:05:00.000Z' };
    for (const key of [{ secretKey: 'sk_live_example' }, { publishableKey: 'pk_live_example' }]) {
      const m = mockFetch(json(200, challenge));
      const res = await new MapSocket({ ...key, fetch: m.fetch, maxRetries: 0 }).fraud.challenge({
        platform: 'android',
        userId: 'u1',
        deviceId: 'd1',
      });
      expect(res).toEqual(challenge);
      expect(m.calls[0]!.method).toBe('POST');
      expect(m.calls[0]!.url).toBe(`${BASE}/v1/fraud/challenge`);
      expect(m.calls[0]!.body).toEqual({ platform: 'android', userId: 'u1', deviceId: 'd1' });
    }
  });

  it('attest posts what the device produced and returns the verdict', async () => {
    const m = mockFetch(
      json(200, { verdict: 'passed', expiresAt: '2026-12-26T10:00:00.000Z' }),
      json(200, { verdict: 'unknown', expiresAt: null }),
    );
    const fraud = client(m.fetch).fraud;
    const nonce = 'n'.repeat(43);
    expect(await fraud.attest({ platform: 'android', userId: 'u1', deviceId: 'd1', nonce, token: 'tok' })).toEqual({
      verdict: 'passed',
      expiresAt: '2026-12-26T10:00:00.000Z',
    });
    expect(m.calls[0]!.url).toBe(`${BASE}/v1/fraud/attest`);
    expect(m.calls[0]!.body).toEqual({ platform: 'android', userId: 'u1', deviceId: 'd1', nonce, token: 'tok' });

    const ios = await fraud.attest({ platform: 'ios', userId: 'u1', deviceId: 'd2', nonce, keyId: 'a2V5', attestation: 'YXR0' });
    expect(ios).toEqual({ verdict: 'unknown', expiresAt: null });
    expect(m.calls[1]!.method).toBe('POST');
    expect(m.calls[1]!.body).toEqual({ platform: 'ios', userId: 'u1', deviceId: 'd2', nonce, keyId: 'a2V5', attestation: 'YXR0' });
  });

  it('attest is retried after 429 rate_limited but not after an error that may have reached the API', async () => {
    const retrying = (fetch: ReturnType<typeof mockFetch>['fetch']) =>
      new MapSocket({ secretKey: 'sk_live_example', fetch, maxRetries: 3 }).fraud;
    const input = { platform: 'android' as const, userId: 'u1', deviceId: 'd1', nonce: 'n', token: 't' };

    const unavailable = mockFetch(apiError(503, 'unavailable'), apiError(400, 'invalid_nonce'));
    await expect(retrying(unavailable.fetch).attest(input)).rejects.toMatchObject({ status: 503 });
    expect(unavailable.calls).toHaveLength(1);

    const offline = mockFetch(new TypeError('fetch failed'), apiError(400, 'invalid_nonce'));
    await expect(retrying(offline.fetch).attest(input)).rejects.toMatchObject({ code: 'network_error' });
    expect(offline.calls).toHaveLength(1);

    const limited = mockFetch(apiError(429, 'rate_limited', 'slow down', { 'retry-after': '0' }), json(200, { verdict: 'passed', expiresAt: null }));
    expect(await retrying(limited.fetch).attest(input)).toMatchObject({ verdict: 'passed' });
    expect(limited.calls).toHaveLength(2);

    // challenge keeps the usual retries.
    const challenge = mockFetch(apiError(503, 'unavailable', 'x', { 'retry-after': '0' }), json(200, { nonce: 'n', expiresAt: 'x' }));
    expect(await retrying(challenge.fetch).challenge(input)).toMatchObject({ nonce: 'n' });
    expect(challenge.calls).toHaveLength(2);
  });

  it.each([
    [402, 'plan_limit'],
    [409, 'attestation_off'],
    [409, 'attestation_not_configured'],
    [409, 'attestation_key_unknown'],
    [400, 'invalid_nonce'],
    [400, 'invalid_attestation'],
    [429, 'rate_limited'],
  ])('attestation errors surface as MapSocketError (%i %s)', async (status, code) => {
    const m = mockFetch(apiError(status, code));
    const fraud = client(m.fetch).fraud;
    const input = { platform: 'ios' as const, userId: 'u1', deviceId: 'd1' };
    const challengeErr = await fraud.challenge(input).catch((e) => e);
    expect(challengeErr).toBeInstanceOf(MapSocketError);
    expect(challengeErr).toMatchObject({ status, code });
    const attestErr = await fraud.attest({ ...input, nonce: 'n', keyId: 'k', assertion: 'a' }).catch((e) => e);
    expect(attestErr).toBeInstanceOf(MapSocketError);
    expect(attestErr).toMatchObject({ status, code });
  });
});
