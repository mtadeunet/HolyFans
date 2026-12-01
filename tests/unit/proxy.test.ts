/**
 * Implements ADR 00-005: Internationalization — "The site root resolves the
 * visitor's Locale ... defaulting to `pt` — the primary market's Locale."
 *
 * Covers the proxy (Next.js 16's renamed Request-Time Middleware) request
 * pipeline: locale-neutral early returns (`/admin`, `/qrcoderedirect`,
 * `/api`), geo routing on non-prefixed paths — `x-vercel-ip-country` in
 * the lusophone set goes to `pt`, any other geolocated country goes to
 * `en` — and the fall-through to next-intl's Accept-Language detection
 * when the geo header is absent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import proxy from '@/proxy';

const BASE_URL = 'https://example.com';

/**
 * Builds a `NextRequest` for `path` against a synthetic host.
 *
 * @param path - Path (optionally with query string) to request.
 * @param headers - Request headers to attach; pass
 *   `x-vercel-ip-country` to simulate Vercel geo detection.
 * @returns A `NextRequest` the proxy can consume.
 */
function makeRequest(
  path: string,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest(new URL(path, BASE_URL), { headers });
}

/**
 * Extracts the redirect target pathname (plus query) from a proxy
 * response, or `null` when the response is not a redirect.
 */
function redirectTarget(response: Response): string | null {
  const location = response.headers.get('location');
  return location === null
    ? null
    : new URL(location).pathname + new URL(location).search;
}

describe('proxy geo detection (x-vercel-ip-country)', () => {
  it.each(['PT', 'BR', 'MZ'])(
    'redirects lusophone geo %s on / to /pt',
    async (country) => {
      const response = await proxy(
        makeRequest('/', { 'x-vercel-ip-country': country })
      );
      expect(redirectTarget(response)).toBe('/pt');
    }
  );

  it.each(['US', 'GB', 'FR'])(
    'redirects non-lusophone geo %s on / to /en',
    async (country) => {
      const response = await proxy(
        makeRequest('/', { 'x-vercel-ip-country': country })
      );
      expect(redirectTarget(response)).toBe('/en');
    }
  );

  it('redirects PT geo on a non-prefixed path to the pt-prefixed equivalent', async () => {
    const response = await proxy(
      makeRequest('/faq', { 'x-vercel-ip-country': 'PT' })
    );
    expect(redirectTarget(response)).toBe('/pt/faq');
  });

  it('redirects US geo on a non-prefixed path to the en-prefixed equivalent', async () => {
    const response = await proxy(
      makeRequest('/faq', { 'x-vercel-ip-country': 'US' })
    );
    expect(redirectTarget(response)).toBe('/en/faq');
  });

  it('lets non-lusophone geo override Accept-Language entirely', async () => {
    const response = await proxy(
      makeRequest('/', {
        'x-vercel-ip-country': 'US',
        'accept-language': 'pt',
      })
    );
    // A present geo header wins over browser-language detection.
    expect(redirectTarget(response)).toBe('/en');
  });

  it('preserves the query string on the pt geo redirect', async () => {
    const response = await proxy(
      makeRequest('/?utm_source=test', { 'x-vercel-ip-country': 'PT' })
    );
    expect(redirectTarget(response)).toBe('/pt?utm_source=test');
  });

  it('preserves the query string on the en geo redirect', async () => {
    const response = await proxy(
      makeRequest('/?utm_source=test', { 'x-vercel-ip-country': 'US' })
    );
    expect(redirectTarget(response)).toBe('/en?utm_source=test');
  });

  it('matches the country code case-insensitively', async () => {
    const response = await proxy(
      makeRequest('/', { 'x-vercel-ip-country': 'pt' })
    );
    expect(redirectTarget(response)).toBe('/pt');
  });

  it('falls through to intlMiddleware when the header is absent', async () => {
    const response = await proxy(makeRequest('/', { 'accept-language': 'en' }));
    expect(redirectTarget(response)).toBe('/en');
  });

  it('does not override an explicit locale prefix', async () => {
    const response = await proxy(
      makeRequest('/en/faq', { 'x-vercel-ip-country': 'PT' })
    );
    // Already-prefixed path passes through intlMiddleware (rewrite, not
    // redirect) — the visitor's explicit Locale choice stands.
    expect(redirectTarget(response)).toBeNull();
  });
});

describe('proxy early returns are unaffected by geo detection', () => {
  it('keeps /admin fail-closed even with PT geo', async () => {
    const response = await proxy(
      makeRequest('/admin', { 'x-vercel-ip-country': 'PT' })
    );
    expect(response.status).toBe(401);
  });

  it('passes /api/* through without a locale redirect', async () => {
    const response = await proxy(
      makeRequest('/api/checkout', { 'x-vercel-ip-country': 'PT' })
    );
    expect(redirectTarget(response)).toBeNull();
  });

  it('still strips the locale prefix from /[locale]/qrcoderedirect', async () => {
    const response = await proxy(
      makeRequest('/pt/qrcoderedirect', { 'x-vercel-ip-country': 'PT' })
    );
    expect(redirectTarget(response)).toBe('/qrcoderedirect');
  });
});

/**
 * Covers the shared next-intl Locale-cookie posture: production responses
 * mark `NEXT_LOCALE` as `Secure`, while non-production responses omit the
 * attribute so local HTTP development can still switch Locales. The cookie
 * remains client-readable; these tests never require or imply `HttpOnly`.
 */
describe('NEXT_LOCALE cookie hardening', () => {
  it('omits Secure outside production so local HTTP Locale switching works', async () => {
    const response = await proxy(makeRequest('/en'));
    const setCookie = response.headers.get('set-cookie');
    expect(setCookie).toContain('NEXT_LOCALE=en');
    expect(setCookie).not.toMatch(/(?:^|;\s*)secure(?:=|;|$)/i);
  });

  it('sets Secure on NEXT_LOCALE in production mode', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    try {
      const { default: productionProxy } = await import('@/proxy');
      const response = await productionProxy(makeRequest('/en'));
      const setCookie = response.headers.get('set-cookie');
      expect(setCookie).toContain('NEXT_LOCALE=en');
      expect(setCookie).toMatch(/(?:^|;\s*)secure(?:=|;|$)/i);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

/**
 * Implements ADR 00-002: Rendering and Hosting Model — "the fail-closed
 * password gate on the Admin Console" and "each must be hardened
 * (input caps, rate limiting, fail-closed auth)".
 *
 * Covers the `/admin` gate's hardening: the shared `lib/admin-auth.ts`
 * credential check (placeholder and length guards, digest comparison)
 * and the per-IP failed-attempt throttle. Unique
 * `x-vercel-forwarded-for` IPs isolate cases — the failure log is
 * module state.
 */
describe('/admin Basic-auth gate hardening (ADR 00-002)', () => {
  const ADMIN_PASSWORD = 'a-long-enough-operator-password';
  const basic = (password: string): string =>
    `Basic ${Buffer.from(`admin:${password}`).toString('base64')}`;

  let ipCounter = 0;
  const adminRequest = (
    password: string = ADMIN_PASSWORD,
    ip?: string
  ): NextRequest => {
    ipCounter += 1;
    return makeRequest('/admin', {
      'x-vercel-forwarded-for':
        ip ?? `10.9.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`,
      authorization: basic(password),
    });
  };

  beforeEach(() => {
    vi.stubEnv('ADMIN_PASSWORD', ADMIN_PASSWORD);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('admits the configured password', async () => {
    const response = await proxy(adminRequest());
    expect(response.status).not.toBe(401);
  });

  it('denies a wrong password', async () => {
    const response = await proxy(adminRequest('not-the-password'));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('Basic');
  });

  it.each(['changeme', 'admin', 'password', 'short'])(
    'fails closed when ADMIN_PASSWORD is the placeholder/short value %j',
    async (password) => {
      vi.stubEnv('ADMIN_PASSWORD', password);
      // Even the perfectly-matching credential is denied — a
      // placeholder or weak configured password grants no access.
      const response = await proxy(adminRequest(password));
      expect(response.status).toBe(401);
    }
  );

  it('locks an IP out after 10 failed attempts — even the correct credential is denied', async () => {
    const ip = '10.8.8.8';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const denied = await proxy(adminRequest('wrong-password', ip));
      expect(denied.status).toBe(401);
    }
    // The exhausted window short-circuits before the credential check.
    const throttled = await proxy(adminRequest(ADMIN_PASSWORD, ip));
    expect(throttled.status).toBe(401);
    // A different IP keeps its own window — the throttle is per-IP.
    const elsewhere = await proxy(adminRequest());
    expect(elsewhere.status).not.toBe(401);
  });

  it('never spends hits on successful logins', async () => {
    const ip = '10.7.7.7';
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const response = await proxy(adminRequest(ADMIN_PASSWORD, ip));
      expect(response.status).not.toBe(401);
    }
  });
});
