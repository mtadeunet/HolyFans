import { NextResponse } from 'next/server';
import { get } from '@vercel/edge-config';
import { NextRequest } from 'next/server';
import { asQrRedirectDestination, SITE_CONFIG_KEY } from '@/lib/site-config';

const QRCODE_REDIRECT_KEY = 'qrcoderedirect';
const QRCODE_REDIRECT_DOTTED_KEY = `${SITE_CONFIG_KEY}.${QRCODE_REDIRECT_KEY}`;

type SiteConfigRecord = {
  sections?: Record<string, unknown>;
};

/**
 * Implements ADR 00-003: Permanent QR Redirect Route - "The route carries
 * `noindex` — it is a handoff artifact, not indexable content".
 *
 * Every redirect this route emits is marked `X-Robots-Tag: noindex` so the
 * handoff URL stays out of search indexes regardless of destination.
 *
 * @param url - Destination URL for the redirect.
 * @returns A `NextResponse` redirect carrying the `noindex` header.
 */
function redirectNoIndex(url: string | URL): NextResponse {
  const response = NextResponse.redirect(url);
  response.headers.set('X-Robots-Tag', 'noindex');
  return response;
}

/**
 * Implements ADR 00-003: Permanent QR Redirect Route - the permanent Route
 * Handler that "reads its destination from Site Config (Edge Config) at
 * request time and issues an HTTP redirect to it" and "MUST always resolve
 * successfully (never 404)", falling back to the site root when the
 * destination is unset or Edge Config cannot be read.
 *
 * @param request - Incoming request; the request origin builds the
 *   site-root fallback URL.
 * @returns A redirect `NextResponse` — never a 404.
 */
export async function GET(request: NextRequest) {
  const fallbackUrl = new URL('/', request.nextUrl).href;

  if (!process.env.EDGE_CONFIG) {
    return redirectNoIndex(fallbackUrl);
  }

  try {
    // Implements ADR 00-003: the emitted destination is constrained to
    // an absolute `https:` URL — a stored value that fails the shared
    // allowlist (hand-edited config, `javascript:`/`http:` input)
    // resolves the site-root fallback rather than a hostile or broken
    // `Location` header.
    const dottedValue = asQrRedirectDestination(
      await get(QRCODE_REDIRECT_DOTTED_KEY)
    );
    if (dottedValue !== null) {
      return redirectNoIndex(dottedValue);
    }

    const siteConfig = await get<SiteConfigRecord>(SITE_CONFIG_KEY);
    const destination = asQrRedirectDestination(
      siteConfig?.sections && typeof siteConfig.sections === 'object'
        ? siteConfig.sections[QRCODE_REDIRECT_KEY]
        : undefined
    );

    if (destination !== null) {
      return redirectNoIndex(destination);
    }

    return redirectNoIndex(fallbackUrl);
  } catch (error) {
    console.error('[qrcoderedirect] Edge Config read failed:', error);
    return redirectNoIndex(fallbackUrl);
  }
}
