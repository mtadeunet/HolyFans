import type { MetadataRoute } from 'next';
import { absoluteAssetUrl } from '@/lib/seo';

/**
 * Implements ADR 00-016: Search Surface — "The robots policy advertises
 * the sitemap and does not substitute for these per-page indexation
 * controls."
 *
 * `robots.txt` — allow all crawlers and advertise the generated
 * `sitemap.xml`. The Canonical Origin resolves from
 * `NEXT_PUBLIC_BASE_URL` through `lib/seo.ts` (localhost placeholder in
 * dev), never a hard-coded identifier (ADR 00-007). The `/admin` tree
 * stays de-indexed through its own `robots` metadata
 * (`app/admin/layout.tsx`), not through exclusions here.
 *
 * @returns The robots policy served at `/robots.txt`.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: absoluteAssetUrl('/sitemap.xml'),
  };
}
