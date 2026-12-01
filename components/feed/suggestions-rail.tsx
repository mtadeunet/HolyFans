import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/lib/navigation';
import {
  FITS,
  isVariantPurchasable,
  PRODUCT,
  purchasableRepresentative,
  type VariantKey,
} from '@/lib/constants';
import { formatPrice } from '@/lib/utils';

interface SuggestionsRailProps {
  /**
   * Implements ADR 00-004: Commerce and Checkout - "Checkout is delegated
   * to the PSP's Hosted Checkout." (interim purchase-surface gate, plan
   * M0) — suggestion cards and the discovery CTA link to the purchase
   * surface only while `PURCHASE_SURFACE_ENABLED` is `'true'`.
   */
  purchaseSurfaceEnabled: boolean;
  /**
   * Implements ADR 00-010: Pre-order and Stock Notification — the
   * server-evaluated per-Variant Stock Flags from Site Config. "A
   * Variant is purchasable exactly when every Availability Flag
   * applying to it in Product Data is on AND its own Stock Flag in
   * Site Config is off" — a fit's card presents its first purchasable
   * Variant and badges sold-out only when no Variant of the fit is
   * purchasable, so a flagged Variant neither blocks the card's link
   * nor drags its purchasable siblings into the badge.
   */
  stockFlags: Record<VariantKey, boolean>;
}

/**
 * Implements ADR 03-002: Landing Page Composition — Three-Column Feed
 * Shell with Simplified Purchase Surface - "A column of product and
 * Variant suggestion cards with a discovery call-to-action and the
 * legal links (privacy, terms) at its foot." and "the Suggestions Rail
 * also joins — it renders at wider viewports only."
 *
 * The Feed Shell's right column: a suggestion card per fit (product
 * name, EUR price, sold-out badge — shown but never linked; multiple
 * fits append the fit label as a disambiguator), each linking
 * the fit's shopper-facing representative — the first purchasable
 * Variant, or the flag-agnostic representative on a fully sold-out
 * fit — plus a discovery CTA card, and the legal links at its foot.
 * Present only at `lg` and wider. Legal links render as inert
 * placeholders until the localized legal routes land (temporary test
 * control; wired to `/{locale}/privacy` and `/{locale}/terms` when
 * those pages exist).
 */
export default function SuggestionsRail({
  purchaseSurfaceEnabled,
  stockFlags,
}: SuggestionsRailProps) {
  const t = useTranslations('feed.suggestions');
  const tProduct = useTranslations('product');
  const tFooter = useTranslations('footer');
  const locale = useLocale();

  // One suggestion card per fit in Product Data, derived generically.
  // The card leads with the product name; the fit label only joins as a
  // disambiguator when the catalog carries multiple fits, so the current
  // single-fit catalog does not present the fit as though it were the
  // product.
  const variants = FITS.map((fit) => ({
    // Implements ADR 00-010 - "Fit-level surfaces ... present the
    // fit's first purchasable Variant": the card's representative is
    // the first purchasable Variant of its fit, so a flagged Variant
    // never turns the card into the purchasable path's dead end.
    variant: purchasableRepresentative(PRODUCT.variants[fit], stockFlags),
    label:
      FITS.length > 1
        ? `${tProduct('name')} — ${tProduct(`fit.${fit}`)}`
        : tProduct('name'),
  }));

  return (
    // Width mirrored by the Promotion Bar's `FeedColumn` — keep in sync.
    // `top`/`height` resolve through `--promotion-bar-offset`, the
    // collapsed-row height the pinned Promotion Bar publishes while it
    // renders: the rail sticks directly beneath the bar, and the height
    // subtraction keeps its bottom-anchored legal links inside the
    // viewport. `0px` fallback = original `top-0 h-screen` layout.
    <aside className="sticky top-[var(--promotion-bar-offset,0px)] hidden h-[calc(100vh_-_var(--promotion-bar-offset,0px))] w-80 flex-shrink-0 flex-col overflow-y-auto border-l border-border bg-background px-6 py-6 lg:flex">
      <h2 className="text-lg font-semibold text-text-primary">{t('title')}</h2>

      <div className="mt-4 space-y-3">
        {variants.map(({ variant, label }) => {
          // Implements ADR 00-010: the representative is the fit's
          // first purchasable Variant, so this is `true` exactly when
          // some Variant of the fit is purchasable — the badge is a
          // whole-fit sold-out, never one Variant's flag.
          const purchasable = isVariantPurchasable(variant, stockFlags);
          const card = (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 transition-colors group-hover:border-accent/40">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-text-primary">
                  {label}
                </p>
                <p className="text-sm text-text-secondary">
                  {/* Promotional compare-at price (ADR 00-004, display
                      only): struck through next to the current price. */}
                  {PRODUCT.compareAtPrice !== undefined && (
                    <s className="mr-1.5">
                      {formatPrice(
                        PRODUCT.compareAtPrice,
                        PRODUCT.currency,
                        locale
                      )}
                    </s>
                  )}
                  <span className="font-medium text-text-primary">
                    {formatPrice(PRODUCT.price, PRODUCT.currency, locale)}
                  </span>
                </p>
              </div>
              {purchasable ? (
                <span className="text-sm font-semibold text-primary">
                  {t('view')}
                </span>
              ) : (
                /* Whole-fit sold-out — no Variant of the fit is
                   purchasable (Availability Flags off, ADR 00-004, or
                   every Stock Flag on, ADR 00-010): shown but never a
                   link to the purchase surface. */
                <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent">
                  {t('sold_out')}
                </span>
              )}
            </div>
          );

          return purchasable && purchaseSurfaceEnabled ? (
            /* Implements ADR 03-002 - "an available Variant suggestion
               selects that Variant on the surface": the card's link
               carries the `?fit=<variantId>` preselection parameter the
               Simplified Purchase Surface honors, naming the fit's
               first purchasable Variant; a fit with no purchasable
               Variant is shown but never linked (Availability Flag,
               ADR 00-004; per-Variant Stock Flag, ADR 00-010). */
            <Link
              key={variant.id}
              href={`/checkout?fit=${variant.id}`}
              className="group block"
            >
              {card}
            </Link>
          ) : (
            <div key={variant.id}>{card}</div>
          );
        })}
      </div>

      {/* Discovery CTA card; its purchase link renders only while the
          gate is open (ADR 00-004 / plan M0). */}
      <div className="mt-6 rounded-xl border border-accent/30 bg-gradient-to-br from-primary to-accent/70 p-5 text-white">
        {/* Serif display face on the heading (ADR 03-001 whitelist);
            explicit text-white overrides the base heading color on the
            gradient card. */}
        <h3 className="font-serif text-lg text-white">{t('discover_title')}</h3>
        <p className="mt-1 text-sm text-white/85">{t('discover_body')}</p>
        {purchaseSurfaceEnabled && (
          <Link
            href="/checkout"
            className="mt-4 inline-block rounded-lg bg-white px-5 py-2 text-sm font-semibold text-primary transition-colors hover:bg-white/90"
          >
            {t('discover_cta')}
          </Link>
        )}
      </div>

      {/* Legal links — inert placeholders until the localized legal
          routes land (temporary control). */}
      <div className="mt-auto pt-8">
        <nav className="flex items-center gap-4 text-xs text-text-secondary">
          <a href="#" className="transition-colors hover:text-primary">
            {tFooter('privacy')}
          </a>
          <a href="#" className="transition-colors hover:text-primary">
            {tFooter('terms')}
          </a>
        </nav>
      </div>
    </aside>
  );
}
