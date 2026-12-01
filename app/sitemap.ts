import type { MetadataRoute } from 'next';
import { SITE_CONFIG } from '@/lib/constants';
import { locales } from '@/lib/i18n';

/**
 * Locale-scoped public routes that exist under `app/[locale]/` — the
 * landing root, the Contact Page, and the purchase surface. The
 * post-checkout return pages (`/checkout/success`, `/checkout/cancel`)
 * are session landings, not crawlable content, and stay out.
 */
const PUBLIC_ROUTES = ['', '/contact', '/checkout'] as const;

/**
 * `sitemap.xml` — one entry per public route per Locale (ADR 00-005).
 * URLs are absolute on the canonical origin (`SITE_CONFIG.url`, from
 * `NEXT_PUBLIC_BASE_URL` — never a hard-coded identifier, ADR 00-007).
 *
 * @returns The sitemap entries served at `/sitemap.xml`.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return locales.flatMap((locale) =>
    PUBLIC_ROUTES.map((route) => ({
      url: `${SITE_CONFIG.url}/${locale}${route}`,
    }))
  );
}
