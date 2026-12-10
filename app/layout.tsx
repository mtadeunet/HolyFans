import type { Metadata, Viewport } from 'next';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SITE_CONFIG } from '@/lib/constants';
import { defaultLocale, locales } from '@/lib/i18n';
import { openGraphLocale } from '@/lib/seo';
import './[locale]/globals.css';

/**
 * Shared root social-card image object. OpenGraph and Twitter consume the
 * same literal so the two card surfaces cannot drift apart.
 */
const socialImage = {
  url: SITE_CONFIG.ogImage,
  width: 1200,
  height: 630,
  alt: SITE_CONFIG.description,
};

/**
 * Root layout — the single `<html>`/`<body>` document for every top-level
 * route tree: the `[locale]` storefront, `/admin`, and the not-found
 * boundaries (a root layout is mandatory for not-found entries).
 *
 * `lang` resolves the request Locale via next-intl — the matched
 * `[locale]` segment for storefront routes, the Primary Locale fallback
 * from `lib/i18n.ts` for everything else (admin, root not-found) — the
 * same resolution `getMessages()` uses (ADR 00-005).
 *
 * Site-wide document metadata lives here; nested trees (e.g. `/admin`)
 * override it with their own `metadata` exports.
 */
export const metadata: Metadata = {
  // The canonical origin resolves like `SITE_CONFIG.url`: the explicit
  // `NEXT_PUBLIC_BASE_URL` env value, else the localhost dev
  // placeholder — never a hard-coded identifier (ADR 00-007).
  metadataBase: new URL(SITE_CONFIG.url),
  // Child pages compose through the brand suffix; the landing overrides
  // this with `title.absolute` because its primary keyword phrase already
  // carries the brand.
  title: {
    default: SITE_CONFIG.name,
    template: `%s | ${SITE_CONFIG.name}`,
  },
  description: SITE_CONFIG.description,
  openGraph: {
    type: 'website',
    url: SITE_CONFIG.url,
    siteName: SITE_CONFIG.name,
    title: SITE_CONFIG.name,
    description: SITE_CONFIG.description,
    // The static root defaults to the Primary Locale; every public page's
    // `generateMetadata` replaces this with its own resolved Locale.
    locale: openGraphLocale(defaultLocale),
    alternateLocale: locales
      .filter((locale) => locale !== defaultLocale)
      .map((locale) => openGraphLocale(locale)),
    images: [socialImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_CONFIG.name,
    description: SITE_CONFIG.description,
    images: [socialImage],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
