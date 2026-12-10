import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./lib/i18n.ts');

/**
 * True only for the development server/build mode. Production builds must
 * not carry development-only CSP escape hatches.
 */
const isDevelopment = process.env.NODE_ENV === 'development';

/**
 * Implements ADR 00-002: Rendering and Hosting Model — "the Request-Time
 * Middleware and the Route Handlers are the attack surface; each must be
 * hardened".
 *
 * Hosts Server Action POSTs may legitimately originate from: the
 * configured canonical origin (`NEXT_PUBLIC_BASE_URL`) plus its
 * apex/www sibling, and localhost for development. Entries are hosts
 * (hostname plus port when the URL carries one), never real-world
 * identifiers hard-coded — the canonical origin is resolved from env,
 * exactly like `SITE_CONFIG.url` in `lib/constants.ts`.
 */
const serverActionOrigins = new Set(['localhost', 'localhost:3000']);
try {
  const canonicalHost = new URL(process.env.NEXT_PUBLIC_BASE_URL).host;
  serverActionOrigins.add(canonicalHost);
  serverActionOrigins.add(
    canonicalHost.startsWith('www.')
      ? canonicalHost.slice(4)
      : `www.${canonicalHost}`
  );
} catch {
  // Unset or unparseable canonical URL (local dev) — localhost suffices.
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  /**
   * Implements ADR 00-002: Rendering and Hosting Model — "each must be
   * hardened". Disables the framework's default `X-Powered-By` disclosure
   * header.
   */
  poweredByHeader: false,
  experimental: {
    // Server Action POSTs dispatch through the `Next-Action` header on
    // any route path; `allowedOrigins` bounds which hosts may invoke
    // them (the framework's Origin/Host CSRF check).
    serverActions: {
      allowedOrigins: [...serverActionOrigins],
    },
  },
  images: {
    /**
     * Implements ADR 00-006: Media and Asset Pipeline - "remote image
     * sources, if ever needed, are confined to an explicit allowlist —
     * never an open wildcard."
     *
     * Explicit allowlist, currently empty: all served imagery originates
     * from in-repo masters under `public/` (and committed assets), so no
     * remote image host is permitted. Add a host here only when a real
     * remote source is introduced.
     */
    remotePatterns: [],
    // Logo imagery requests quality=95 (premium brand marks); default is 75.
    qualities: [75, 95],
  },
  /**
   * Implements ADR 03-004: Model Profiles — deployed serverless
   * functions only carry traced files and `public/` assets ship to
   * the CDN instead, so every route that enumerates
   * `public/images/profiles/` needs the folders traced in. Every
   * consumer — the Admin Console's pickers and the request-time
   * `sitemap.xml` metadata auxiliary included — reads the profiles root
   * through the narrow glob: a few committed image masters, so the trace
   * cost is bounded. `sitemap.xml` additionally traces the per-Locale
   * message catalogs and Product Data source file because ADR 00-016
   * derives truthful `lastModified` values from those files at request
   * time; serverless bundles do not otherwise carry unimported source
   * files for direct `fs.stat` reads.
   */
  outputFileTracingIncludes: {
    '/admin': ['./public/images/profiles/**/*'],
    '/[locale]': ['./public/images/profiles/**/*'],
    '/[locale]/u/[slug]': ['./public/images/profiles/**/*'],
    '/sitemap.xml': [
      './public/images/profiles/**/*',
      './messages/*.json',
      './lib/constants.ts',
    ],
    '/api/likes': ['./public/images/profiles/**/*'],
  },
  /**
   * Implements ADR 00-002: Rendering and Hosting Model — "each must be
   * hardened". Baseline response hardening on every route: MIME
   * sniffing and framing are denied, referrer leakage is scoped to
   * origin on cross-origin navigations, and the Permissions-Policy
   * surface is emptied — the Storefront uses no camera/mic/geo
   * capability. HSTS is deliberately left to the Hosting Platform:
   * its automatic deployment-domain policy is preloaded and stronger
   * than a non-preloaded application override.
   *
   * The CSP ships Report-Only: enforced CSP is deliberately withheld so
   * nothing breaks at launch while the report stream (browser devtools
   * / platform observability) validates the policy — `default-src
   * 'self'` with the allowances the Storefront actually uses: inline
   * styles (Tailwind/runtime style attributes), a development-only eval
   * escape hatch required by the dev toolchain, same-origin API fetches
   * plus the PSP endpoints the checkout handoff touches, and the
   * PSP-hosted checkout frame targets.
   */
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy-Report-Only',
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline'${
                isDevelopment ? " 'unsafe-eval'" : ''
              }`,
              // Google Fonts: the stylesheet @import in globals.css
              // (fonts.googleapis.com) and the font files it references
              // (fonts.gstatic.com).
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob:",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' https://*.stripe.com https://*.stripe.network",
              'frame-src https://js.stripe.com https://checkout.stripe.com',
              "form-action 'self' https://checkout.stripe.com",
              "base-uri 'self'",
              "frame-ancestors 'none'",
              "object-src 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
