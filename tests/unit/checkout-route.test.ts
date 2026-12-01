/**
 * Implements ADR 00-007: Quality Tooling and CI - "Unit tests cover logic
 * with real behavior."
 *
 * Implements ADR 00-004: Commerce and Checkout - "creates Sessions
 * idempotently — retries never produce duplicate Checkout Sessions".
 * The idempotency key is BODY-AWARE (`attemptId` plus a fingerprint of
 * the normalized submission): identical retries dedupe, while a shopper
 * changing destination country or quantity after a failed handoff mints
 * a new Session rather than silently replaying the stale one.
 *
 * Implements ADR 00-010: Pre-order and Stock Notification — the Site
 * Config Stock Flags compose with Product Data Availability Flags at
 * checkout: a flagged Variant answers `sold_out` drift before any
 * Session is created.
 *
 * Covers `app/api/checkout/route.ts`: the gated 404, the `sold_out`
 * drift the Stock Flags add, the `phone_number_collection` and
 * `allowed_countries` Session fields, and the idempotency contract.
 * `@/lib/stripe` and `@/lib/site-config-server` are mocked at the
 * module boundary (the PSP client and the config store are the true
 * external dependencies); body parsing, rate limiting, cart
 * validation, and the fingerprint run for real.
 *
 * The handler's rate log is module state: each request sends from a
 * unique `x-vercel-forwarded-for` IP so cases stay isolated.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getStripeClient } from '@/lib/stripe';
import { getSiteConfig } from '@/lib/site-config-server';
import { DEFAULT_SITE_CONFIG } from '@/lib/site-config';
import { PRODUCT } from '@/lib/constants';
import { POST } from '@/app/api/checkout/route';

const { sessionsCreateMock } = vi.hoisted(() => ({
  sessionsCreateMock: vi.fn(),
}));

vi.mock('@/lib/stripe', () => ({ getStripeClient: vi.fn() }));
vi.mock('@/lib/site-config-server', () => ({ getSiteConfig: vi.fn() }));

const mockedStripeClient = vi.mocked(getStripeClient);
const mockedSiteConfig = vi.mocked(getSiteConfig);

const SESSION_URL = 'https://checkout.stripe.com/c/pay/cs_test_synthetic';
const VARIANT_ID = PRODUCT.variants.female[0].id;

const VALID_BODY = {
  items: [{ variantId: VARIANT_ID, quantity: 1 }],
  locale: 'en',
  shippingCountry: 'PT',
  attemptId: 'attempt-uuid-synthetic-1',
};

let ipCounter = 0;

/**
 * Build a POST `NextRequest` to `/api/checkout` from a fresh client IP
 * (the rate window is per-IP, so unique IPs isolate cases).
 *
 * @param body - The JSON body object, or a raw string for malformed input.
 * @returns The request the handler consumes.
 */
function makeRequest(body: unknown): NextRequest {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  ipCounter += 1;
  return new NextRequest('https://example.test/api/checkout', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-vercel-forwarded-for': `192.0.2.${ipCounter}`,
    },
    body: raw,
  });
}

/** The `idempotencyKey` passed with session-create call `n`. */
function idempotencyKeyOf(call: number): string {
  return (sessionsCreateMock.mock.calls[call][1] as { idempotencyKey: string })
    .idempotencyKey;
}

/** The `SessionCreateParams` passed with session-create call `n`. */
function sessionParamsOf(call: number): Record<string, unknown> {
  return sessionsCreateMock.mock.calls[call][0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
  sessionsCreateMock.mockResolvedValue({ url: SESSION_URL });
  mockedStripeClient.mockReturnValue({
    checkout: { sessions: { create: sessionsCreateMock } },
  } as unknown as ReturnType<typeof getStripeClient>);
  mockedSiteConfig.mockResolvedValue(DEFAULT_SITE_CONFIG);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/checkout — gate and Stock Flag enforcement (ADR 00-004/00-010)', () => {
  it('answers 404 while the Purchase-Surface Gate is closed', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', undefined);
    const response = await POST(makeRequest(VALID_BODY));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: 'checkout_unavailable',
    });
    expect(sessionsCreateMock).not.toHaveBeenCalled();
  });

  it('answers 409 sold_out drift when the Site Config Stock Flag is on', async () => {
    mockedSiteConfig.mockResolvedValue({
      ...DEFAULT_SITE_CONFIG,
      stock: { ...DEFAULT_SITE_CONFIG.stock, [VARIANT_ID]: true },
    });

    const response = await POST(makeRequest(VALID_BODY));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'cart_drift',
      corrections: [{ variantId: VARIANT_ID, reason: 'sold_out' }],
    });
    // A flagged Variant never reaches the PSP.
    expect(sessionsCreateMock).not.toHaveBeenCalled();
  });

  it('creates the Session when no Stock Flag applies', async () => {
    const response = await POST(makeRequest(VALID_BODY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: SESSION_URL });
    expect(sessionsCreateMock).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/checkout — Session fields (ADR 00-004/00-015)', () => {
  it('collects the customer phone number for fulfillment', async () => {
    await POST(makeRequest(VALID_BODY));
    expect(sessionParamsOf(0).phone_number_collection).toEqual({
      enabled: true,
    });
  });

  it('locks allowed_countries to the shopper-declared destination', async () => {
    await POST(makeRequest(VALID_BODY));
    const collection = sessionParamsOf(0).shipping_address_collection as {
      allowed_countries: string[];
    };
    expect(collection.allowed_countries).toEqual(['PT']);
  });
});

describe('POST /api/checkout — body-aware idempotency (ADR 00-004)', () => {
  it('reuses the idempotency key on an identical retry — dedupe stands', async () => {
    const attempt = { ...VALID_BODY, attemptId: 'shared-attempt' };
    await POST(makeRequest(attempt));
    await POST(makeRequest(attempt));
    expect(sessionsCreateMock).toHaveBeenCalledTimes(2);
    expect(idempotencyKeyOf(0)).toBe(idempotencyKeyOf(1));
  });

  it('mints a new key for the same attemptId when the destination country changes', async () => {
    await POST(makeRequest({ ...VALID_BODY, attemptId: 'shared-attempt' }));
    await POST(
      makeRequest({
        ...VALID_BODY,
        attemptId: 'shared-attempt',
        shippingCountry: 'DE',
      })
    );
    expect(sessionsCreateMock).toHaveBeenCalledTimes(2);
    expect(idempotencyKeyOf(0)).not.toBe(idempotencyKeyOf(1));
  });

  it('mints a new key for the same attemptId when the quantity changes', async () => {
    await POST(makeRequest({ ...VALID_BODY, attemptId: 'shared-attempt' }));
    await POST(
      makeRequest({
        ...VALID_BODY,
        attemptId: 'shared-attempt',
        items: [{ variantId: VARIANT_ID, quantity: 2 }],
      })
    );
    expect(idempotencyKeyOf(0)).not.toBe(idempotencyKeyOf(1));
  });
});
