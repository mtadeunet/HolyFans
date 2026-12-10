import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import FeedShell from '@/components/feed/feed-shell';
import JsonLd from '@/components/seo/json-ld';
import BuyNow from '@/components/sections/buy-now';
import TestModeBanner from '@/components/ui/test-mode-banner';
import {
  isVariantPurchasable,
  PRODUCT,
  SITE_CONFIG,
  VARIANTS,
} from '@/lib/constants';
import { isPurchaseSurfaceEnabled } from '@/lib/purchase-surface';
import {
  absoluteAssetUrl,
  breadcrumbJsonLd,
  localizedPageMetadata,
  localizedRouteUrl,
  resolveLocale,
} from '@/lib/seo';
import { getSiteConfig } from '@/lib/site-config-server';

interface CheckoutPageMetadataProps {
  /** Next.js 16 dynamic params — a Promise resolved at request time. */
  params: Promise<{ locale: string }>;
}

/**
 * Implements ADR 00-005: Internationalization and ADR 00-016: Search
 * Surface — per-Locale metadata plus canonical and hreflang cross-links
 * for the purchase surface.
 *
 * Implements ADR 00-016's localized metadata ownership: the catalog
 * strings are templates that interpolate `PRODUCT.name` at metadata-
 * generation time rather than hard-code a Product Data instance value.
 * As a nested page it intentionally composes through the root title
 * template rather than using an absolute title.
 *
 * @param params - Dynamic route params carrying the Locale prefix.
 * @returns Localized canonical, hreflang, OpenGraph, and Twitter metadata.
 */
export async function generateMetadata({
  params,
}: CheckoutPageMetadataProps): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: 'metadata' });

  return localizedPageMetadata({
    locale,
    route: '/checkout',
    title: t('product.title', { name: PRODUCT.name }),
    description: t('product.description', { name: PRODUCT.name }),
    imageAlt: t('shared.og_image_alt', { name: PRODUCT.name }),
  });
}

/**
 * Implements ADR 00-002: Rendering and Hosting Model - "Site Config is read
 * from Edge Config at request time."
 *
 * The page renders at request time so the purchase-surface gate is evaluated
 * per request: setting `PURCHASE_SURFACE_ENABLED` in a non-production
 * environment and restarting the server restores the surface without a
 * rebuild (the verification path required by plan M0).
 */
export const dynamic = 'force-dynamic';

/**
 * Locale-prefixed checkout page — the Simplified Purchase Surface inside
 * the Feed Shell.
 *
 * Implements ADR 03-002: Landing Page Composition — Three-Column Feed
 * Shell with Simplified Purchase Surface - "On a Product Page route
 * the Feed Surface carries a single occupant — the Simplified Purchase
 * Surface, presented as a plain centered panel inside the column, not
 * as a Post Card." Nav Rail section entries get `returnToFeed` so they
 * resolve back to the landing's feed units within the same Locale.
 *
 * Implements ADR 00-004: Commerce and Checkout - "Checkout is delegated to
 * the PSP's Hosted Checkout." The surface stays gated until the M4
 * launch: when `PURCHASE_SURFACE_ENABLED` is not `'true'` the page
 * renders the not-found response.
 *
 * @returns The shell-wrapped `BuyNow` purchase surface when the gate is
 *   open; otherwise a 404 not-found response via `notFound()`.
 */
export default async function CheckoutPage({
  params,
}: CheckoutPageMetadataProps) {
  if (!isPurchaseSurfaceEnabled()) {
    notFound();
  }

  const [{ locale: rawLocale }, { chrome, stock }] = await Promise.all([
    params,
    getSiteConfig(),
  ]);
  const locale = resolveLocale(rawLocale);
  const [tMetadata, tPurchase] = await Promise.all([
    getTranslations({ locale, namespace: 'metadata' }),
    getTranslations({ locale, namespace: 'purchase' }),
  ]);
  const canonicalUrl = localizedRouteUrl(locale, '/checkout');

  // Implements ADR 00-016: Search Surface — the Product entity's offer
  // price, currency, and availability derive programmatically from Product
  // Data and the same purchasability rule that governs the Product Page,
  // while its human-readable "description ... [is] localized in the page's
  // Locale through the same catalog composition rule as the page's
  // metadata". `isVariantPurchasable` composes each Variant's Availability
  // Flag with its Site Config Stock Flag (ADRs 00-004/00-010), so neither
  // an operator stock toggle nor a promotional price change can desync the
  // structured data from the storefront. One flat Offer per catalog
  // Variant carries that Variant id in schema.org's valid Offer `sku`
  // property; there is exactly one Product entity, never a nested
  // pseudo-product per offer.
  //
  // Implements ADR 00-011: Page Model and Product Routes — the canonical
  // slug is "a dedicated Product Data field decoupled from internal
  // identifiers". The transitional Product Page binding of ADR 00-016
  // keeps every page-level URL on `/checkout` until the route migration,
  // so the slug is consumed here as the schema.org `@id` fragment on the
  // canonical page URL (`<canonical-page-url>#<slug>`): a conventional
  // document-local identifier for the Product entity that neither
  // synthesizes a product path nor translates the slug.
  const productJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${canonicalUrl}#${PRODUCT.slug}`,
    name: PRODUCT.name,
    description: tMetadata('product.description', { name: PRODUCT.name }),
    image: Object.values(PRODUCT.images)
      .flat()
      .map((image) => absoluteAssetUrl(image)),
    brand: {
      '@type': 'Brand',
      name: SITE_CONFIG.name,
    },
    offers: VARIANTS.map((variant) => ({
      '@type': 'Offer',
      url: canonicalUrl,
      priceCurrency: PRODUCT.currency,
      price: PRODUCT.price,
      availability: isVariantPurchasable(variant, stock)
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      sku: variant.id,
      itemCondition: 'https://schema.org/NewCondition',
    })),
  };
  const breadcrumbs = breadcrumbJsonLd({
    locale,
    route: '/checkout',
    homeLabel: tMetadata('shared.home'),
    currentLabel: PRODUCT.name,
  });

  return (
    <>
      <JsonLd data={[productJsonLd, breadcrumbs]} />
      <FeedShell
        chrome={chrome}
        purchaseSurfaceEnabled
        returnToFeed
        stockFlags={stock}
      >
        <TestModeBanner />
        {/* ADR 00-016 requires the page's single h1 in the rendered
            document itself. It is server-rendered here rather than inside
            BuyNow because BuyNow intentionally returns null until its
            client-side Cart hydration effect runs. The two background
            sections stay contiguous so the visual rhythm is unchanged. */}
        <section className="bg-background pt-16 md:pt-24 lg:pt-32">
          <div className="container">
            <div className="mx-auto mb-8 max-w-lg text-center">
              <h1 className="mb-4 font-serif text-3xl text-text-primary md:text-4xl">
                {tPurchase('title')}
              </h1>
              <p className="text-text-secondary">{tPurchase('subtitle')}</p>
            </div>
          </div>
        </section>
        {/* Implements ADR 00-010: a Variant's Stock Flag resolves that
            Variant non-purchasable, so its selection presents the
            Pre-order state in place of the purchase action. */}
        <BuyNow stockFlags={stock} />
      </FeedShell>
    </>
  );
}
