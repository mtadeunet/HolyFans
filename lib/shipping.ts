/**
 * Implements ADR 00-004: Commerce and Checkout - the checkout Route Handler
 * "creates a Checkout Session describing the validated Cart and the
 * fulfillment details the PSP must collect (shipping address and shipping
 * options, so total cost is shown before payment)".
 *
 * Owner-editable shipping configuration. Rates and estimates are
 * owner-supplied values in code-managed Product Data style — edit here and
 * redeploy to change; they are never read from the shopper's request.
 *
 * Per-country rates (owner decision): Stripe Checkout Sessions cannot
 * scope a Session's `shipping_options` per country, so the shopper
 * declares the destination country on the purchase surface before the
 * Session is created. The Session's `allowed_countries` is locked to that
 * single country — Stripe then enforces that the collected address
 * matches it — and the Session carries only that country's rate: the
 * Portugal tier for `PT`, the Europe tier for every other allowed
 * country.
 */

/**
 * ISO 3166-1 alpha-2 codes of the countries shipping is offered to:
 * Portugal plus every other EU member state.
 */
export const SHIPPING_COUNTRIES: readonly string[] = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
];

/**
 * A single shipping option shown on the Hosted Checkout page.
 */
export interface ShippingOptionConfig {
  /** Stable identifier for logs and code references. */
  id: string;
  /** Label shown to the shopper on the Stripe-hosted page. */
  displayName: string;
  /** Price in euro cents (VAT-inclusive, like product prices). */
  amountCents: number;
  /** Delivery estimate range, in business days. */
  minBusinessDays: number;
  maxBusinessDays: number;
}

/**
 * Implements ADR 00-004: Commerce and Checkout - "total cost is shown
 * before payment" — and ADR 03-003: Promotion Bar - the threshold both
 * the checkout shipping swap and the Promotion Bar's `belowFreeShipping`
 * condition key on.
 *
 * DEFAULT complimentary-shipping threshold in euro cents. The live
 * value is `siteConfig.shipping.freeShippingThresholdCents` —
 * operator-editable through the Admin Console; this constant is only
 * the fallback a missing `shipping` group normalizes to, and
 * checkout/campaign code must prefer the Site Config value. When the
 * server-validated Cart subtotal reaches it, the checkout Route
 * Handler swaps the country's shipping option for its complimentary
 * (amount-0) variant, and a Promotion Campaign with `belowFreeShipping`
 * can target shoppers still below it. Compared against the subtotal
 * only — the amount comes from Product Data, never the client. `0`
 * disables the swap entirely.
 */
export const FREE_SHIPPING_THRESHOLD_CENTS = 10000; // €100 — owner-confirmed default

/**
 * OWNER-SUPPLIED PLACEHOLDER RATES — replace with real carrier pricing.
 * One flat tier per destination class: `PT` ships at the Portugal tier,
 * every other allowed country at the Europe tier (see the module
 * comment for the pre-declared-country model).
 */
const PORTUGAL_RATE: ShippingOptionConfig = {
  id: 'pt-standard',
  displayName: 'Portugal — Standard',
  amountCents: 490, // PLACEHOLDER — owner to confirm
  minBusinessDays: 2,
  maxBusinessDays: 4,
};

const EUROPE_RATE: ShippingOptionConfig = {
  id: 'eu-standard',
  displayName: 'Europe — Standard',
  amountCents: 990, // PLACEHOLDER — owner to confirm
  minBusinessDays: 3,
  maxBusinessDays: 7,
};

/**
 * The complimentary variants offered once a server-validated subtotal
 * meets the configured free-shipping threshold
 * (`siteConfig.shipping.freeShippingThresholdCents`, ADR 03-003) —
 * data constants mirroring the standard tiers rather than derived
 * renames, so the labels never drift from the owner-editable pair.
 */
const PORTUGAL_COMPLIMENTARY_RATE: ShippingOptionConfig = {
  id: 'pt-complimentary',
  displayName: 'Portugal — Complimentary',
  amountCents: 0,
  minBusinessDays: 2,
  maxBusinessDays: 4,
};

const EUROPE_COMPLIMENTARY_RATE: ShippingOptionConfig = {
  id: 'eu-complimentary',
  displayName: 'Europe — Complimentary',
  amountCents: 0,
  minBusinessDays: 3,
  maxBusinessDays: 7,
};

/**
 * Implements ADR 00-004: Commerce and Checkout - "creates a Checkout
 * Session describing the validated Cart and the fulfillment details the
 * PSP must collect (shipping address and shipping options, so total
 * cost is shown before payment)".
 *
 * Resolve the single standard shipping option for a shopper-declared
 * destination country: the Portugal tier for `PT`, the Europe tier for
 * every other allowed country. Callers must pass a member of
 * `SHIPPING_COUNTRIES` — membership is validated upstream in the Route
 * Handler's body parsing; the resolution itself never reads a price
 * from the client.
 *
 * @param country - ISO 3166-1 alpha-2 destination country code.
 * @returns The country's `ShippingOptionConfig`.
 */
export function shippingOptionForCountry(
  country: string
): ShippingOptionConfig {
  return country === 'PT' ? PORTUGAL_RATE : EUROPE_RATE;
}

/**
 * Implements ADR 03-003: Promotion Bar - "the checkout swap" — the
 * complimentary twin of `shippingOptionForCountry`, resolved for the
 * same shopper-declared destination country when the free-shipping
 * threshold applies.
 *
 * @param country - ISO 3166-1 alpha-2 destination country code.
 * @returns The country's amount-0 `ShippingOptionConfig`.
 */
export function complimentaryShippingOptionForCountry(
  country: string
): ShippingOptionConfig {
  return country === 'PT'
    ? PORTUGAL_COMPLIMENTARY_RATE
    : EUROPE_COMPLIMENTARY_RATE;
}
