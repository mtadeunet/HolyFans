import createMiddleware from 'next-intl/middleware';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminCredential } from './lib/admin-auth';
import { clientIp, limitReached, recordHit } from './lib/api-guard';
import { locales, defaultLocale, localeCookie, type Locale } from './lib/i18n';

const intlMiddleware = createMiddleware({
  locales,
  defaultLocale,
  localeCookie,
  localeDetection: true,
});

/**
 * ISO alpha-2 codes of the lusophone (Portuguese-speaking) countries:
 * Portugal, Brazil, Angola, Mozambique, Cabo Verde, Guinea-Bissau,
 * São Tomé and Príncipe, Timor-Leste, Equatorial Guinea, and Macau.
 * Compared uppercase; geo headers are normalized before lookup.
 */
const LUSOPHONE_COUNTRIES: ReadonlySet<string> = new Set([
  'PT',
  'BR',
  'AO',
  'MZ',
  'CV',
  'GW',
  'ST',
  'TL',
  'GQ',
  'MO',
]);

function unauthorizedResponse() {
  return new NextResponse('Authentication required', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="HolyFans Admin", charset="UTF-8"',
    },
  });
}

/**
 * Implements ADR 00-016: Search Surface — "The apex host permanently
 * redirects to the `www` host." The Canonical Origin is configuration
 * (`NEXT_PUBLIC_BASE_URL`), never a tracked identifier (ADR 00-007); when
 * that configured origin is the secure `www` host, a request to its apex
 * sibling is redirected there before any route-specific logic. Preview
 * hosts and every other non-apex host pass through unchanged.
 *
 * @param request - The inbound request being proxied.
 * @returns A permanent redirect to the Canonical Origin for apex-host
 *   requests; otherwise `null`.
 */
function canonicalOriginRedirect(request: NextRequest): NextResponse | null {
  const configuredOrigin = process.env.NEXT_PUBLIC_BASE_URL;
  if (!configuredOrigin) return null;

  try {
    const canonicalUrl = new URL(configuredOrigin);
    if (
      canonicalUrl.protocol !== 'https:' ||
      !canonicalUrl.hostname.startsWith('www.')
    ) {
      return null;
    }

    const apexHost =
      canonicalUrl.hostname.slice(4) +
      (canonicalUrl.port === '' ? '' : `:${canonicalUrl.port}`);
    const requestHost = (
      request.headers.get('host') ?? request.nextUrl.host
    ).toLowerCase();
    if (requestHost !== apexHost.toLowerCase()) return null;

    const redirectUrl = request.nextUrl.clone();
    redirectUrl.protocol = canonicalUrl.protocol;
    redirectUrl.hostname = canonicalUrl.hostname;
    redirectUrl.port = canonicalUrl.port;
    return NextResponse.redirect(redirectUrl, 308);
  } catch {
    return null;
  }
}

/**
 * Implements ADR 00-002: Rendering and Hosting Model — "the fail-closed
 * password gate on the Admin Console" and "each must be hardened
 * (input caps, rate limiting, fail-closed auth)".
 *
 * Failed-attempt throttle for the credential check: at most
 * `AUTH_FAILURE_LIMIT` failed Basic-auth attempts per client IP inside
 * `AUTH_FAILURE_WINDOW_MS` — the check-only/record-only pair of
 * `lib/api-guard.ts`, so successful logins never spend a hit. Per-
 * instance state like every rate log in that module; an exhausted
 * window short-circuits BEFORE the credential comparison, so a burst
 * of guesses costs no verify work. The credential itself verifies
 * through `lib/admin-auth.ts` — the single verification module shared
 * with the Server Actions' own gate (constant-time digest compare,
 * placeholder and length guards, fail-closed on an unset password).
 */
const AUTH_FAILURE_LIMIT = 10;
const AUTH_FAILURE_WINDOW_MS = 15 * 60_000;
const authFailureLog = new Map<string, number[]>();

/**
 * Whether a path names a locale-neutral asset rather than a Locale page.
 * Public asset filenames carry an extension in their final segment
 * (`/sitemap.xml`, `/robots.txt`, `/favicon.ico`, `/images/…`), while
 * framework assets live under `/_next` whether or not the final segment
 * carries a dot — importantly `/_next/image` does not. The proxy matcher
 * must include all of those paths so the apex-host duty is site-wide
 * (ADR 00-016), but once the canonical-host question is settled they must
 * bypass Locale routing: an asset is not a Locale page and prefixing it
 * would break the exact public URL the crawler or browser requested.
 *
 * @param pathname - The normalized request pathname.
 * @returns `true` for framework asset paths or final segments carrying a
 *   file extension.
 */
function isLocaleNeutralAssetPath(pathname: string): boolean {
  return (
    pathname === '/_next' ||
    pathname.startsWith('/_next/') ||
    /\/[^/]*\.[^/]+$/.test(pathname)
  );
}

/**
 * Request pipeline, in order:
 * 1. Canonical Origin — the apex host permanently redirects to the secure
 *    `www` host configured as the Canonical Origin (ADR 00-016).
 * 2. `/admin*` — hardened Basic-auth gate: a per-IP failed-attempt
 *    throttle, then the shared `lib/admin-auth.ts` credential check
 *    (fail closed, never reaches i18n).
 * 3. `/qrcoderedirect`, `/api*`, framework assets, and extension-bearing
 *    public assets — locale-neutral early returns.
 * 4. `/[locale]/qrcoderedirect` — stripped back to the locale-neutral route.
 * 5. Geo detection — a present `x-vercel-ip-country` on a non-prefixed path
 *    routes lusophone countries into the `pt` tree and every other
 *    geolocated country into `en` (see inline ADR stamp); an absent header
 *    falls through.
 * 6. `intlMiddleware` — prefix routing + Accept-Language detection for
 *    Locale page paths, defaulting to the `pt` Primary Locale.
 *
 * The `proxy.ts` file convention is Next.js 16's renamed Request-Time
 * Middleware — same semantics, Node runtime, `middleware.ts` deprecated.
 */
export default async function proxy(
  request: NextRequest
): Promise<NextResponse> {
  const canonicalRedirect = canonicalOriginRedirect(request);
  if (canonicalRedirect !== null) return canonicalRedirect;

  const { pathname } = request.nextUrl;
  const normalizedPath =
    pathname.endsWith('/') && pathname !== '/'
      ? pathname.slice(0, -1)
      : pathname;

  if (normalizedPath === '/admin' || normalizedPath.startsWith('/admin/')) {
    const ip = clientIp(request);
    // The window-check precedes the credential verify — an exhausted
    // IP is denied before any digest work (and the denied request does
    // not extend its own window, the same record-only-on-capacity
    // semantics `allowRequest` applies). Only failures record a hit:
    // an operator's successful logins and page loads are never counted.
    if (
      limitReached(
        ip,
        authFailureLog,
        AUTH_FAILURE_LIMIT,
        AUTH_FAILURE_WINDOW_MS
      )
    ) {
      return unauthorizedResponse();
    }
    if (await verifyAdminCredential(request.headers.get('authorization'))) {
      return NextResponse.next();
    }
    recordHit(ip, authFailureLog, AUTH_FAILURE_WINDOW_MS);
    return unauthorizedResponse();
  }

  if (normalizedPath === '/qrcoderedirect') {
    return NextResponse.next();
  }

  // The checkout Route Handler (ADR 00-002's enumerated dynamic surface)
  // lives outside the Locale trees: `/api/*` must reach it directly —
  // running intlMiddleware here would locale-prefix the POST.
  if (normalizedPath === '/api' || normalizedPath.startsWith('/api/')) {
    return NextResponse.next();
  }

  // Search-surface files, public imagery, and framework build/image
  // assets are exact locale-neutral resources, not unprefixed pages.
  // They are inside the matcher so the apex redirect above remains
  // site-wide; on every other host they pass through before geo
  // detection or next-intl can invent a Locale prefix. This guard is
  // intentionally broader than the dotted-file rule because
  // `/_next/image` has no extension in its pathname.
  if (isLocaleNeutralAssetPath(normalizedPath)) {
    return NextResponse.next();
  }

  const localeRedirectRegex = new RegExp(
    `^/(?:${locales.join('|')})/qrcoderedirect$`
  );
  if (localeRedirectRegex.test(normalizedPath)) {
    return NextResponse.redirect(new URL('/qrcoderedirect', request.url));
  }

  // Implements ADR 00-005: Internationalization — "The site root resolves the
  // visitor's Locale ... defaulting to `pt` — the primary market's Locale."
  // Vercel's `x-vercel-ip-country` geo header (ISO alpha-2) routes visitors
  // into a Locale tree ahead of browser-language detection: lusophone
  // countries go to `pt`, every other geolocated country to `en`, and an
  // absent header (local dev, non-Vercel hosts) falls through to
  // intlMiddleware's Accept-Language detection and `pt` default. Only
  // non-prefixed paths qualify — already-prefixed URLs express an explicit
  // Locale choice (per the same ADR) and must not be overridden.
  const hasLocalePrefix = locales.some(
    (locale) =>
      normalizedPath === `/${locale}` ||
      normalizedPath.startsWith(`/${locale}/`)
  );
  const geoCountry = request.headers.get('x-vercel-ip-country')?.toUpperCase();
  if (!hasLocalePrefix && geoCountry !== undefined) {
    const geoLocale: Locale = LUSOPHONE_COUNTRIES.has(geoCountry)
      ? defaultLocale
      : 'en';
    const geoRedirectUrl = request.nextUrl.clone();
    geoRedirectUrl.pathname =
      normalizedPath === '/'
        ? `/${geoLocale}`
        : `/${geoLocale}${normalizedPath}`;
    return NextResponse.redirect(geoRedirectUrl);
  }

  return intlMiddleware(request);
}

export const config = {
  // Implements ADR 00-016: Search Surface — the apex redirect "applies
  // only to an exact-host match" and admits no path exception. Run the
  // proxy on every path, including `/_next/*`; the locale-neutral asset
  // guard above is what keeps framework assets from being mangled after
  // the canonical-host duty has run.
  matcher: ['/(.*)'],
};
