import type { Metadata } from 'next';
import { SITE_CONFIG } from '@/lib/constants';
import { defaultLocale, locales, type Locale } from '@/lib/i18n';

/**
 * Implements ADR 00-005: Internationalization — "SEO parity is provided
 * through per-Locale metadata and hreflang cross-linking (with an
 * `x-default` entry pointing at the Primary Locale tree)" — and ADR
 * 00-016: Search Surface, whose canonical, language-alternate,
 * structured-data URL, and social-card URL values all derive from the
 * Canonical Origin.
 *
 * SEO URL and metadata helpers shared by every public Locale-prefixed
 * page. All absolute URLs derive from `SITE_CONFIG.url` — the canonical
 * origin configured through `NEXT_PUBLIC_BASE_URL` — so no real-world
 * identifier or deployment origin is hard-coded (identifier hygiene,
 * ADR 00-007). Trailing slashes are normalized once because the public
 * route convention uses no trailing slash.
 */
const CANONICAL_ORIGIN = SITE_CONFIG.url.replace(/\/+$/, '');

/** OpenGraph locale codes for the two Locales fixed by ADR 00-005. */
const OPEN_GRAPH_LOCALES: Record<Locale, string> = {
  pt: 'pt_PT',
  en: 'en_US',
};

/** String-shaped lookup backing `resolveLocale`'s type guard. */
const LOCALE_VALUES: ReadonlySet<string> = new Set(locales);

/**
 * Narrow a route param to one of the two shipped Locales. The proxy only
 * routes the `pt` and `en` trees into these pages, so any other value is a
 * programming or routing error rather than input that should silently
 * become Portuguese search metadata.
 *
 * @param value - The raw `locale` dynamic segment.
 * @returns `value` narrowed to a shipped Locale.
 * @throws `TypeError` when the value is not a shipped Locale.
 */
export function resolveLocale(value: string): Locale {
  if (!LOCALE_VALUES.has(value)) {
    throw new TypeError(`unsupported locale: ${value}`);
  }
  return value as Locale;
}

/**
 * Resolve a root-relative public asset path against the canonical origin.
 * JSON-LD requires absolute URLs and cannot rely on `metadataBase`. The
 * helper deliberately accepts only the root-relative shape every caller
 * uses; accepting and repairing relative strings would hide programming
 * errors in URL authorship.
 *
 * @param path - Root-relative asset path such as `/images/og-image.jpg`.
 * @returns The absolute canonical asset URL.
 * @throws `TypeError` when `path` is not root-relative.
 */
export function absoluteAssetUrl(path: string): string {
  if (!path.startsWith('/')) {
    throw new TypeError(`asset path must be root-relative: ${path}`);
  }
  return `${CANONICAL_ORIGIN}${path}`;
}

/**
 * Resolve a Locale-prefixed public route to its absolute canonical URL.
 * The route convention mirrors `app/sitemap.ts`: the landing root is
 * `/<Locale>` without a trailing slash; nested routes keep their exact
 * lowercase path. Callers pass either the landing's empty route or an
 * already root-relative route, so no speculative normalization is needed.
 *
 * @param locale - The Locale prefix to apply.
 * @param route - Locale-stripped route (`''` for the landing root).
 * @returns The absolute canonical route URL.
 * @throws `TypeError` when `route` is neither empty nor root-relative.
 */
export function localizedRouteUrl(locale: Locale, route = ''): string {
  if (route !== '' && !route.startsWith('/')) {
    throw new TypeError(`route must be empty or root-relative: ${route}`);
  }
  return absoluteAssetUrl(`/${locale}${route}`);
}

/**
 * The OpenGraph locale code for a shipped Locale (`pt_PT` / `en_US`).
 *
 * @param locale - The storefront Locale.
 * @returns The locale code OpenGraph expects.
 */
export function openGraphLocale(locale: Locale): string {
  return OPEN_GRAPH_LOCALES[locale];
}

/**
 * Implements ADR 00-005: Internationalization — hreflang cross-linking
 * between the `pt` and `en` trees, with `x-default` pointing at the
 * Primary Locale tree.
 *
 * @param route - Locale-stripped route (`''` for the landing root).
 * @returns Absolute hreflang URLs keyed by Locale plus `x-default`.
 */
export function hreflangAlternates(route = ''): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const locale of locales) {
    languages[locale] = localizedRouteUrl(locale, route);
  }
  languages['x-default'] = localizedRouteUrl(defaultLocale, route);
  return languages;
}

interface LocalizedPageMetadataInput {
  /** Resolved storefront Locale for the page being described. */
  locale: Locale;
  /** Locale-stripped canonical route (`''` for the landing root). */
  route: string;
  /** Localized title from the message catalog. */
  title: string;
  /** Localized description from the message catalog. */
  description: string;
  /** Localized alt text for the shared social-card image. */
  imageAlt: string;
  /** `true` bypasses the root title template (the landing page only). */
  absoluteTitle?: boolean;
}

/**
 * Build the complete metadata block shared by public Locale-prefixed
 * pages: localized title/description, self-referential canonical URL,
 * symmetric hreflang entries, localized OpenGraph fields, and the large
 * Twitter card. Social titles mirror the document's final composed title.
 * `absoluteTitle` is set only on the landing because the brand-plus-keyword
 * string is already complete; other pages intentionally compose through
 * the root page-title-plus-brand template.
 *
 * @param input - Localized copy and route identity for the page.
 * @returns A Next.js `Metadata` object for `generateMetadata`.
 */
export function localizedPageMetadata({
  locale,
  route,
  title,
  description,
  imageAlt,
  absoluteTitle = false,
}: LocalizedPageMetadataInput): Metadata {
  const canonicalUrl = localizedRouteUrl(locale, route);
  const socialTitle = absoluteTitle ? title : `${title} | ${SITE_CONFIG.name}`;
  const socialImage = {
    url: SITE_CONFIG.ogImage,
    width: 1200,
    height: 630,
    alt: imageAlt,
  };

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: hreflangAlternates(route),
    },
    openGraph: {
      type: 'website',
      url: canonicalUrl,
      siteName: SITE_CONFIG.name,
      title: socialTitle,
      description,
      locale: openGraphLocale(locale),
      alternateLocale: locales
        .filter((alternate) => alternate !== locale)
        .map((alternate) => openGraphLocale(alternate)),
      images: [socialImage],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description,
      images: [socialImage],
    },
  };
}

interface BreadcrumbJsonLdInput {
  /** Resolved storefront Locale for the breadcrumb URLs. */
  locale: Locale;
  /** Locale-stripped route of the current page. */
  route: string;
  /** Localized label of the landing root crumb. */
  homeLabel: string;
  /** Localized label of the current page crumb. */
  currentLabel: string;
}

/**
 * Build the two-level `BreadcrumbList` shared by non-root public pages.
 * URLs are locale-prefixed and canonical so the structured data cannot
 * diverge from the metadata's canonical/hreflang pair.
 *
 * @param input - Route identity and localized crumb labels.
 * @returns A schema.org `BreadcrumbList` object ready for `JsonLd`.
 */
export function breadcrumbJsonLd({
  locale,
  route,
  homeLabel,
  currentLabel,
}: BreadcrumbJsonLdInput): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: homeLabel,
        item: localizedRouteUrl(locale, ''),
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: currentLabel,
        item: localizedRouteUrl(locale, route),
      },
    ],
  };
}
