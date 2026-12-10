import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merge conditional class names and resolve Tailwind class conflicts.
 * @param inputs - Class values accepted by `clsx`.
 * @returns A single merged class-name string.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format a numeric price as a localized currency string.
 * @param price - Amount in major currency units (e.g. euros).
 * @param currency - ISO 4217 currency code; EUR per ADR 00-004.
 * @param locale - BCP 47 formatting locale; defaults to the storefront's
 *   `pt-PT` convention so existing callers keep their behavior. Call
 *   sites that know the shopper's Locale should pass it (e.g. `en` →
 *   `€90.00`).
 * @param options - Optional `Intl.NumberFormat` overrides for a caller
 *   with a specific editorial presentation need. The currency style and
 *   code remain fixed by the first two parameters; existing callers keep
 *   the currency default's two-decimal behavior by passing nothing.
 * @returns The formatted price (e.g. `90,00 €` for `pt-PT`).
 */
export function formatPrice(
  price: number,
  currency: string = 'EUR',
  locale: string = 'pt-PT',
  options: Intl.NumberFormatOptions = {}
): string {
  return new Intl.NumberFormat(locale, {
    ...options,
    style: 'currency',
    currency: currency,
  }).format(price);
}

/**
 * Implements ADR 00-016: Search Surface — catalog templates "MUST NOT
 * hard-code a concrete product ... price" while owner-approved editorial
 * copy must keep its exact localized punctuation and spacing.
 *
 * Format a Product Data price for interpolation into sentence copy. This
 * uses the same `Intl.NumberFormat` currency mechanism as the product-price
 * display through `formatPrice`, with two deliberate copy-level differences:
 * insignificant zero cents are omitted (`90 €`, `€90`) while fractional
 * amounts keep two digits, and ICU non-breaking currency spaces are
 * normalized to the ordinary spaces used in the approved captions. The
 * storefront's short `pt` Locale is canonicalized to `pt-PT` because the
 * approved Portuguese copy follows Portugal's amount-first currency order;
 * generic CLDR `pt` places the euro symbol before the amount.
 *
 * @param price - Amount in major currency units from Product Data.
 * @param currency - ISO 4217 currency code; EUR per ADR 00-004.
 * @param locale - Storefront Locale or explicit BCP 47 formatting locale.
 * @returns The locale-aware inline price string, using ordinary spaces.
 */
export function formatInlinePrice(
  price: number,
  currency: string = 'EUR',
  locale: string = 'pt-PT'
): string {
  const formattingLocale = locale === 'pt' ? 'pt-PT' : locale;
  return formatPrice(price, currency, formattingLocale, {
    minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
    maximumFractionDigits: 2,
  }).replace(/[\u00a0\u202f]/g, ' ');
}
