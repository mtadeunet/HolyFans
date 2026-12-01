import type { MetadataRoute } from 'next';
import { SITE_CONFIG } from '@/lib/constants';

/**
 * `robots.txt` — allow all crawlers and advertise the generated
 * `sitemap.xml`. The canonical origin resolves from
 * `NEXT_PUBLIC_BASE_URL` via `SITE_CONFIG.url` (localhost placeholder in
 * dev), never a hard-coded identifier (ADR 00-007). The `/admin` tree
 * stays de-indexed through its own `robots` metadata
 * (`app/admin/layout.tsx`), not through exclusions here.
 *
 * @returns The robots policy served at `/robots.txt`.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${SITE_CONFIG.url}/sitemap.xml`,
  };
}
