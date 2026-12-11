/**
 * The one error type every MapSocket SDK throws.
 *
 * - `status` is the HTTP status, or `0` when no response arrived (network error, timeout) or the SDK refused the
 *   call before sending it.
 * - `code` is the API's error code (`invalid_request`, `invalid_key`, `plan_limit`, `secret_key_required`,
 *   `origin_not_allowed`, `not_found`, `rate_limited`, `monthly_quota_exceeded`, …) or one of the SDK's own:
 *   `network_error`, `timeout`, `invalid_response`, `invalid_signature`, `signature_expired`, `location_unavailable`,
 *   `location_unusable`.
 * - `retryAfter` is the number of seconds the API asked us to wait (429 `rate_limited`).
 */
export class MapSocketError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;

  constructor(status: number, code: string, message: string, options?: { retryAfter?: number; cause?: unknown }) {
    super(message);
    this.name = 'MapSocketError';
    this.status = status;
    this.code = code;
    if (options?.retryAfter !== undefined) this.retryAfter = options.retryAfter;
    if (options?.cause !== undefined) (this as { cause?: unknown }).cause = options.cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Thrown by `verifyWebhook` when a signature is missing, malformed, wrong or too old. */
export class WebhookVerificationError extends MapSocketError {
  constructor(code: 'missing_signature' | 'invalid_signature' | 'signature_expired' | 'invalid_payload', message: string) {
    super(400, code, message);
    this.name = 'WebhookVerificationError';
  }
}

export const SECRET_KEY_IN_APP_MESSAGE = 'Secret keys must never ship in apps; use a publishable key (pk_live_…)';
