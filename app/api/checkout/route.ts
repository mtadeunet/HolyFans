import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { allowRequest, clientIp, readCappedJson } from '@/lib/api-guard';
import { PRODUCT, SITE_CONFIG } from '@/lib/constants';
import {
  CheckoutLineInput,
  MAX_CART_LINES,
  validateCart,
} from '@/lib/checkout-validation';
import { locales, type Locale } from '@/lib/i18n';
import { isPurchaseSurfaceEnabled } from '@/lib/purchase-surface';
import {
  complimentaryShippingOptionForCountry,
  SHIPPING_COUNTRIES,
  shippingOptionForCountry,
} from '@/lib/shipping';
import { getSiteConfig } from '@/lib/site-config-server';
import { getStripeClient } from '@/lib/stripe';

/**
 * Implements ADR 00-002: Rendering and Hosting Model - "the single checkout
 * Route Handler on the **Node runtime** (required by the PSP SDK), which
 * creates Checkout Sessions (ADR 00-004)". This handler is part of the
 * enumerated dynamic surface; no other request-time endpoints may be added
 * without a new ADR.
 */
export const runtime = 'nodejs';

/**
 * Request-body cap (~8 KB): the payload is a small JSON object of Cart
 * lines — anything larger is abuse input.
 */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Implements ADR 00-002: Rendering and Hosting Model - "each must be
 * hardened (input caps, rate limiting, fail-closed auth)".
 *
 * Basic in-memory rate limit: at most `RATE_LIMIT` Session-creation
 * POSTs per client IP per the shared rate window (`lib/api-guard.ts`).
 * This is per-instance state — on a serverless fleet each instance
 * enforces its own window, which is
 * adequate for a single-product launch (plan M3); throttled requests
 * surface to the shopper as the "checkout unavailable" state.
 */
const RATE_LIMIT = 10;
const requestLog = new Map<string, number[]>();

/**
 * Stripe Price IDs per Variant size, env-configured — test-mode ids
 * locally, live ids in production. `STRIPE_PRICE_ID_FEMALE_M` covers
 * Variant `nsr-female-m`; `STRIPE_PRICE_ID_FEMALE_L` covers Variant
 * `nsr-female-l`. When a Variant's id is unset the handler falls back to
 * inline `price_data` built from Product Data, so prices are
 * server-authoritative either way (ADR 00-004).
 */
const STRIPE_PRICE_IDS: Record<string, string | undefined> = {
  'nsr-female-m': process.env.STRIPE_PRICE_ID_FEMALE_M,
  'nsr-female-l': process.env.STRIPE_PRICE_ID_FEMALE_L,
};

/**
 * JSON body the client posts: Cart lines (identifiers + quantities only —
 * prices are NEVER taken from the client, ADR 00-004), the shopper's
 * Locale, the shopper-declared destination country the Session locks
 * `allowed_countries` to — it selects which server-side rate applies,
 * it never carries a price — and an idempotency key unique per checkout
 * attempt.
 */
interface CheckoutRequestBody {
  items: CheckoutLineInput[];
  locale: Locale;
  shippingCountry: string;
  attemptId: string;
}

/**
 * Narrow parsed JSON to the expected body shape.
 *
 * @param body - `JSON.parse` output (untrusted).
 * @returns The typed body, or `null` when any field is malformed.
 */
function parseBody(body: unknown): CheckoutRequestBody | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const candidate = body as Record<string, unknown>;

  if (
    !Array.isArray(candidate.items) ||
    candidate.items.length === 0 ||
    candidate.items.length > MAX_CART_LINES
  ) {
    return null;
  }
  for (const item of candidate.items) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const line = item as Record<string, unknown>;
    if (
      typeof line.variantId !== 'string' ||
      line.variantId.length === 0 ||
      line.variantId.length > 128 ||
      typeof line.quantity !== 'number'
    ) {
      return null;
    }
  }

  if (
    typeof candidate.locale !== 'string' ||
    !(locales as readonly string[]).includes(candidate.locale)
  ) {
    return null;
  }

  // The declared destination country must be one shipping is offered
  // to — a 2-letter code in `SHIPPING_COUNTRIES`. It only selects which
  // server-side rate applies; anything malformed or unsupported fails
  // the request closed like any other malformed field.
  if (
    typeof candidate.shippingCountry !== 'string' ||
    candidate.shippingCountry.length !== 2 ||
    !SHIPPING_COUNTRIES.includes(candidate.shippingCountry)
  ) {
    return null;
  }

  if (
    typeof candidate.attemptId !== 'string' ||
    candidate.attemptId.length === 0 ||
    candidate.attemptId.length > 255
  ) {
    return null;
  }

  return candidate as unknown as CheckoutRequestBody;
}

/**
 * Implements ADR 00-004: Commerce and Checkout - "creates Sessions
 * idempotently — retries never produce duplicate Checkout Sessions".
 *
 * `integration_identifier` is optional on the API version the SDK pins
 * (2026-09-30.endive): an opaque marker grouping this integration's
 * Checkout Sessions in the Stripe Dashboard. The `holyfans-m3-` prefix
 * plus a random 8-letter suffix is the prescribed pattern for tagging
 * checkout flows.
 *
 * @returns A `holyfans-m3-xxxxxxxx` identifier with 8 random letters.
 */
function integrationIdentifier(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const suffix = Array.from(randomBytes(8))
    .map((byte) => alphabet[byte % alphabet.length])
    .join('');
  return `holyfans-m3-${suffix}`;
}

/**
 * Implements ADR 00-004: Commerce and Checkout - "the shopper's Cart is
 * submitted to the Storefront's single checkout Route Handler ... then
 * redirects the shopper to the PSP-hosted payment page".
 *
 * Creates a Stripe Checkout Session from the server-side re-validated
 * Cart and returns the Hosted Checkout URL.
 *
 * Error contract (consumed by `components/sections/buy-now.tsx`):
 * - `404 {error: 'checkout_unavailable'}` — purchase-surface gate closed
 *   (fail-closed, same as the checkout pages).
 * - `400 {error: 'invalid_request'}` — malformed/oversized body.
 * - `409 {error: 'cart_drift', corrections}` — Cart/Product Data
 *   divergence; the shopper sees "cart updated — review changes".
 * - `429 {error: 'checkout_unavailable'}` — rate-limited.
 * - `502 {error: 'checkout_unavailable'}` — Stripe key unset, Stripe
 *   outage, or Session creation failure; the Cart is preserved.
 *
 * @param request - The POST request.
 * @returns `{url}` pointing at the Hosted Checkout page on success.
 */
export async function POST(request: NextRequest) {
  /**
   * Implements ADR 00-002: Rendering and Hosting Model - "each must be
   * hardened (input caps, rate limiting, fail-closed auth)". The
   * purchase-surface gate applies to this handler exactly like the gated
   * pages: when `PURCHASE_SURFACE_ENABLED` is not `'true'` the endpoint
   * answers 404 — checked first, before rate limiting or any body work.
   */
  if (!isPurchaseSurfaceEnabled()) {
    return NextResponse.json(
      { error: 'checkout_unavailable' },
      { status: 404 }
    );
  }

  if (!allowRequest(clientIp(request), requestLog, RATE_LIMIT)) {
    return NextResponse.json(
      { error: 'checkout_unavailable' },
      { status: 429 }
    );
  }

  // Input cap: reject oversized bodies before parsing.
  const parsed = await readCappedJson(request, MAX_BODY_BYTES);
  if (parsed === null) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const body = parseBody(parsed);
  if (!body) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const siteConfig = await getSiteConfig();

  // Server-side re-validation: prices, Variants, Availability Flags,
  // and Purchase Caps come only from Product Data (ADR 00-004) — and
  // the Site Config Stock Flags compose with them (ADR 00-010), so the
  // operator's live per-Variant toggle is enforced here, not only in
  // the presentation layer: a flagged Variant answers `sold_out` drift.
  const validation = validateCart(body.items, siteConfig.stock);
  if (!validation.ok) {
    return NextResponse.json(
      { error: 'cart_drift', corrections: validation.corrections },
      { status: 409 }
    );
  }

  const stripe = getStripeClient();
  if (!stripe) {
    return NextResponse.json(
      { error: 'checkout_unavailable' },
      { status: 502 }
    );
  }

  /**
   * Implements ADR 00-004: Commerce and Checkout - amounts derive only
   * from server-side Product Data — and ADR 03-003: Promotion Bar -
   * "the checkout swap": a server-validated subtotal at/above
   * `siteConfig.shipping.freeShippingThresholdCents` upgrades the
   * country's shipping option to its complimentary variant (amount 0,
   * same delivery estimate) — the fulfillment of the `belowFreeShipping`
   * offer the Promotion Bar advertises off the same Site Config value.
   * A threshold of `0` disables the swap.
   *
   * The subtotal derives from Product Data `PRODUCT.price` — under the
   * current single-price catalog this equals the charged total; if a
   * Variant ever resolves to a Stripe Price ID carrying a different
   * amount, this comparison must key on the priced total instead.
   */
  const unitCents = Math.round(PRODUCT.price * 100);
  const subtotalCents = validation.lines.reduce(
    (sum, { quantity }) => sum + unitCents * quantity,
    0
  );
  const complimentary =
    siteConfig.shipping.freeShippingThresholdCents > 0 &&
    subtotalCents >= siteConfig.shipping.freeShippingThresholdCents;
  const shippingOption = complimentary
    ? complimentaryShippingOptionForCountry(body.shippingCountry)
    : shippingOptionForCountry(body.shippingCountry);

  // Absolute URLs are resolved server-side with per-deployment
  // precedence: `NEXT_PUBLIC_BASE_URL` > the server-only `VERCEL_URL`
  // system variable (auto-exposed on every deployment, never inlined
  // into client bundles — so share surfaces keep the canonical URL
  // while checkout gets the real deployment origin) > `SITE_CONFIG.url`
  // (canonical/localhost fallback; see lib/constants.ts) — never the
  // client-controlled Host header in `request.nextUrl.origin`. `||` is
  // used rather than `??` so a set-but-empty `NEXT_PUBLIC_BASE_URL`
  // falls through.
  const origin =
    process.env.NEXT_PUBLIC_BASE_URL ||
    (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : SITE_CONFIG.url);

  /**
   * Implements ADR 00-004: Commerce and Checkout - "creates a Checkout
   * Session describing the validated Cart and the fulfillment details the
   * PSP must collect (shipping address and shipping options, so total
   * cost is shown before payment)".
   *
   * Implements ADR 00-004: Commerce and Checkout - "No tax is computed
   * or collected at checkout: the checkout Route Handler creates
   * Checkout Sessions with automatic tax disabled, and no PSP tax
   * service is used". Sessions carry no
   * `automatic_tax` and line items/shipping rates carry no
   * `tax_behavior`; VAT determination, reporting, and remittance are an
   * out-of-band accounting responsibility handled by the owner's
   * accountant outside the PSP.
   *
   * Note (owner decision): Checkout Sessions cannot scope shipping
   * options per country, so the shopper declares the destination
   * country on the purchase surface before the Session is created —
   * `allowed_countries` is locked to that single country (Stripe then
   * enforces that the collected address matches it) and the Session
   * carries only that country's rate (see lib/shipping.ts).
   */
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    integration_identifier: integrationIdentifier(),
    locale: body.locale,
    /**
     * Implements ADR 00-015: Transactional Notifications — "The
     * Thank-You Email renders in the Checkout Session's Locale." The
     * shopper's Locale is recorded on the Session so the PSP event
     * receiver (`app/api/webhooks/stripe/route.ts`) can render the
     * customer-facing email in it without a lookup table — the
     * receiver validates it against the supported set.
     */
    metadata: { locale: body.locale },
    /**
     * Implements ADR 00-004: Commerce and Checkout - "the PSP confirms
     * the order and delivers the receipt to the customer — the payment
     * record stays PSP-native; the Order Ledger the receiver persists
     * (ADR 00-015) is the Storefront's fulfillment/audit copy, never a
     * second system of record". `customer_creation: 'always'` upgrades
     * every payment-mode Session from a guest checkout to a persisted
     * Stripe Customer carrying the email collected on the hosted page,
     * so the PSP-native receipt has a deterministic recipient — Stripe's
     * automatic-receipt path falls back to the Customer's email when no
     * `receipt_email` is set — for immediate methods and for
     * delayed-confirmation methods (e.g. Multibanco) whose receipt is
     * emitted when the async payment settles, and so orders group under
     * Customers in the Dashboard for the operator's manual Fulfillment.
     */
    customer_creation: 'always',
    /**
     * Implements ADR 00-004: Commerce and Checkout - "the fulfillment
     * details the PSP must collect" — the customer phone number joins
     * the collected shipping details: the Order Ledger records
     * `customer_details.phone` (ADR 00-015) and manual Fulfillment
     * ships against it.
     */
    phone_number_collection: { enabled: true },
    line_items: validation.lines.map(({ variant, quantity }) => {
      const priceId = STRIPE_PRICE_IDS[variant.id];
      return priceId
        ? { quantity, price: priceId }
        : {
            quantity,
            price_data: {
              currency: 'eur',
              unit_amount: unitCents,
              product_data: {
                name: `${PRODUCT.name} — ${variant.name} (${variant.size})`,
                images: variant.images[0]
                  ? [`${origin}${variant.images[0]}`]
                  : undefined,
              },
            },
          };
    }),
    shipping_address_collection: {
      allowed_countries: [
        body.shippingCountry as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry,
      ],
    },
    shipping_options: [shippingOption].map((option) => ({
      shipping_rate_data: {
        display_name: option.displayName,
        type: 'fixed_amount',
        fixed_amount: { amount: option.amountCents, currency: 'eur' },
        delivery_estimate: {
          minimum: { unit: 'business_day', value: option.minBusinessDays },
          maximum: { unit: 'business_day', value: option.maxBusinessDays },
        },
      },
    })),
    success_url: `${origin}/${body.locale}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/${body.locale}/checkout/cancel`,
  };

  /**
   * Implements ADR 00-004: Commerce and Checkout - "creates Sessions
   * idempotently — retries never produce duplicate Checkout Sessions".
   *
   * The idempotency key is body-aware: `attemptId` alone is minted once
   * per mounted purchase session, and Stripe replays the FIRST response
   * for a repeated key even when the payload changed — a shopper who
   * adjusts country or quantity after a failed handoff would silently
   * receive the stale Session (wrong country lock, wrong rate). The
   * fingerprint is a deterministic short hash of the normalized
   * submission — sorted Variant/quantity pairs, destination country,
   * Locale — so identical retries still dedupe while any changed input
   * mints a new Session. The `attemptId` prefix is bounded so the key
   * always fits Stripe's 255-character idempotency limit.
   */
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        items: validation.lines
          .map(({ variant, quantity }) => [variant.id, quantity] as const)
          .sort(([a], [b]) => a.localeCompare(b)),
        shippingCountry: body.shippingCountry,
        locale: body.locale,
      })
    )
    .digest('hex')
    .slice(0, 16);
  const idempotencyKey = `${body.attemptId.slice(0, 128)}:${fingerprint}`;

  try {
    const session = await stripe.checkout.sessions.create(params, {
      idempotencyKey,
    });
    if (!session.url) {
      return NextResponse.json(
        { error: 'checkout_unavailable' },
        { status: 502 }
      );
    }
    return NextResponse.json({ url: session.url });
  } catch (error) {
    // Graceful failure posture (ADR 00-002): a PSP outage or credential
    // problem must degrade to the "checkout unavailable" state, never a
    // crash — the shopper's Cart is preserved for retry.
    console.error('[checkout] Session creation failed:', error);
    return NextResponse.json(
      { error: 'checkout_unavailable' },
      { status: 502 }
    );
  }
}
