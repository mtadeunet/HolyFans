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
import proxy, { config as proxyConfig } from '@/proxy';

const BASE_URL = 'https://example.com';

// The Canonical Origin is request-time configuration. Force it absent by
// default so geo, admin, API, and asset cases cannot depend on the shell
// environment in which the suite happens to run; Canonical Origin cases
// opt into concrete values themselves.
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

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

/**
 * Implements ADR 00-016: Search Surface — the apex host permanently
 * redirects to the configured secure `www` Canonical Origin before any
 * Locale, admin, API, or QR-route logic runs.
 */
describe('proxy Canonical Origin redirect', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the matcher truly site-wide so framework assets also enter the canonical-host duty', () => {
    expect(proxyConfig.matcher).toEqual(['/(.*)']);

    // Regex-level assertion of the exported pattern: pages, dotted public
    // assets, and extensionless `_next` endpoints are all inside the
    // canonical-host duty. Their locale-neutral pass-through is the proxy
    // function's responsibility, not the matcher's.
    const matcherPattern = new RegExp(`^${proxyConfig.matcher[0]}$`);
    expect(matcherPattern.test('/')).toBe(true);
    expect(matcherPattern.test('/sitemap.xml')).toBe(true);
    expect(matcherPattern.test('/robots.txt')).toBe(true);
    expect(matcherPattern.test('/images/foo.jpg')).toBe(true);
    expect(matcherPattern.test('/pt/checkout')).toBe(true);
    expect(matcherPattern.test('/_next/static/chunk.js')).toBe(true);
    expect(matcherPattern.test('/_next/image')).toBe(true);
  });

  it('redirects the apex host to the configured www host with path and query intact', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(
      new NextRequest('https://example.com/faq?utm_source=test')
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(
      'https://www.example.com/faq?utm_source=test'
    );
  });

  it.each(['/sitemap.xml', '/robots.txt', '/favicon.ico', '/images/foo.jpg'])(
    'redirects apex asset %s with its exact dotted path intact',
    async (path) => {
      vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
      const response = await proxy(
        new NextRequest(`https://example.com${path}?v=1`)
      );

      expect(response.status).toBe(308);
      expect(response.headers.get('location')).toBe(
        `https://www.example.com${path}?v=1`
      );
    }
  );

  it.each(['/sitemap.xml', '/robots.txt', '/favicon.ico', '/images/foo.jpg'])(
    'does not locale-redirect canonical-host asset %s',
    async (path) => {
      vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
      const response = await proxy(
        new NextRequest(`https://www.example.com${path}`, {
          headers: { 'x-vercel-ip-country': 'PT' },
        })
      );

      expect(redirectTarget(response)).toBeNull();
    }
  );

  it('redirects apex framework assets to www with path and query intact', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(
      new NextRequest('https://example.com/_next/static/chunk.js?v=1')
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(
      'https://www.example.com/_next/static/chunk.js?v=1'
    );
  });

  it('passes canonical-host framework build assets through untouched', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(
      new NextRequest('https://www.example.com/_next/static/chunk.js', {
        headers: { 'x-vercel-ip-country': 'PT' },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(redirectTarget(response)).toBeNull();
  });

  it('passes extensionless canonical-host image-optimizer paths through untouched', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(
      new NextRequest(
        'https://www.example.com/_next/image?url=%2Fimages%2Ffoo.jpg&w=640&q=75',
        { headers: { 'x-vercel-ip-country': 'PT' } }
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(redirectTarget(response)).toBeNull();
  });

  it('redirects apex image-optimizer requests to www with the query intact', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(
      new NextRequest(
        'https://example.com/_next/image?url=%2Fimages%2Ffoo.jpg&w=640&q=75'
      )
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(
      'https://www.example.com/_next/image?url=%2Fimages%2Ffoo.jpg&w=640&q=75'
    );
  });

  it('redirects apex admin and API requests before their route-specific handling', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');

    const adminResponse = await proxy(
      new NextRequest('https://example.com/admin')
    );
    const apiResponse = await proxy(
      new NextRequest('https://example.com/api/checkout')
    );

    expect(adminResponse.status).toBe(308);
    expect(adminResponse.headers.get('location')).toBe(
      'https://www.example.com/admin'
    );
    expect(apiResponse.status).toBe(308);
    expect(apiResponse.headers.get('location')).toBe(
      'https://www.example.com/api/checkout'
    );
  });

  it('leaves the configured www host itself on the Locale pipeline with no redirect', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.com');
    const response = await proxy(new NextRequest('https://www.example.com/en'));

    // The exact resulting behavior is next-intl's non-redirect rewrite for
    // an already-prefixed Locale page: no `Location`, no 3xx status.
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(redirectTarget(response)).toBeNull();
  });

  it('does not invent a www redirect when the configured origin is not a secure www host', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'http://example.com');
    const response = await proxy(
      new NextRequest('https://example.com/', {
        headers: { 'x-vercel-ip-country': 'PT' },
      })
    );

    expect(redirectTarget(response)).toBe('/pt');
  });

  it('has no apex redirect duty when the canonical origin is secure but not a www host', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://example.com');
    const response = await proxy(
      new NextRequest('https://example.com/faq', {
        headers: { 'x-vercel-ip-country': 'PT' },
      })
    );

    // The request continues down the ordinary Locale pipeline instead of
    // fabricating an apex→www duty the configured origin does not imply.
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://example.com/pt/faq');
  });

  it('fails open to the Locale pipeline when NEXT_PUBLIC_BASE_URL is missing', async () => {
    const response = await proxy(
      new NextRequest('https://example.com/faq', {
        headers: { 'x-vercel-ip-country': 'PT' },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://example.com/pt/faq');
  });

  it.each(['', 'not-a-url', 'http://', 'https://'])(
    'fails open without crashing or apex-redirecting malformed NEXT_PUBLIC_BASE_URL %j',
    async (configuredOrigin) => {
      vi.stubEnv('NEXT_PUBLIC_BASE_URL', configuredOrigin);
      const response = await proxy(
        new NextRequest('https://example.com/faq?x=1', {
          headers: { 'x-vercel-ip-country': 'PT' },
        })
      );

      // A malformed value disables only the canonical-host duty. The exact
      // observable behavior is the normal geo redirect on the original host.
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(
        'https://example.com/pt/faq?x=1'
      );
    }
  );
});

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
