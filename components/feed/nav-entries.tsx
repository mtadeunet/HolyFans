import type { ReactNode } from 'react';
import { Link } from '@/lib/navigation';

/**
 * Implements ADR 03-002: Landing Page Composition — Three-Column Feed
 * Shell with Simplified Purchase Surface - the Nav Rail holds "a
 * store-adapted list of icon-and-label navigation entries ... Entries
 * are store-purpose only — landing sections, the purchase surface, and
 * the contact channel through the Contact Page of ADR 00-014.
 * Social-platform concepts are not carried over, except creator
 * profiles ... Messages and notifications remain excluded."
 *
 * Shared definition and rendering of the shell's navigation entries so
 * the desktop Nav Rail and the mobile bottom navigation band present the
 * identical set — one source, two renderings.
 */

/** One shell navigation entry. */
export interface FeedNavEntry {
  /** Message key under `feed.nav` resolving the localized label. */
  key: 'home' | 'shop' | 'faq' | 'contact' | 'cart';
  /** In-feed anchor (`#…`), an internal Locale-routed path, or an
   *  external deep link. */
  href: string;
  /** `true` for an external link (opens in a new tab). */
  external?: boolean;
  /** `true` marks an internal locale-routed path (the shop entry, the
   *  purchase surface, the Contact Page, or a `/{locale}#<anchor>`
   *  return link on the purchase/contact routes), rendered through the
   *  localized `Link` rather than a raw anchor. */
  internal?: boolean;
  /** `true` marks the entry as purchase-surface gated — filtered out by
   *  `buildFeedNavEntries` while the gate is closed. */
  gated?: boolean;
  /** `true` marks the entry as the visually prominent purchase item on
   *  the mobile bottom navigation band. */
  prominent?: boolean;
  /** e2e anchor carried on the rendered element (`nav-cart`). */
  testId?: string;
  /** Icon glyph shared by both renderings. */
  icon: ReactNode;
}

/**
 * Build the shell's navigation entries.
 *
 * Implements ADR 00-014: Contact Channel — the shell's `contact`
 * navigation entry is an internal Locale-routed link to the Contact
 * Page and is always rendered — it depends on no external
 * configuration; the form is the channel. The shared entry definition
 * keeps the desktop Nav Rail and the mobile bottom band identical.
 *
 * The cart entry is filtered by the fail-closed purchase-surface gate
 * (ADR 00-004 / plan M0): absent entirely while
 * `PURCHASE_SURFACE_ENABLED` is not `'true'`. The shop entry is never
 * gated: it is always a locale-routed internal link to the Product
 * Page (`/checkout`), on every route and under either flag state.
 *
 * @param purchaseSurfaceEnabled - Server-evaluated gate; `false` removes
 *   the cart entry so no cart `/checkout` anchor renders (the always-on
 *   shop entry still links there).
 * @param returnToFeed - `true` off the landing (purchase and contact
 *   routes): in-feed anchor entries (home, faq) become
 *   `/{locale}#<anchor>` Links back to the landing's feed units
 *   (ADR 03-002) instead of same-page anchors. The shop entry is
 *   unaffected — it targets the Product Page, not a feed unit.
 * @returns The ordered, fully gated navigation entries.
 */
export function buildFeedNavEntries(
  purchaseSurfaceEnabled: boolean,
  returnToFeed = false
): FeedNavEntry[] {
  // Off the landing, same-page anchors have no target — entries that
  // point at landing feed units resolve to `/{locale}#<anchor>`
  // through the localized Link (Locale prefix preserved, ADR 00-005).
  const feedHref = (anchor: string): Pick<FeedNavEntry, 'href' | 'internal'> =>
    returnToFeed
      ? { href: `/#${anchor}`, internal: true }
      : { href: `#${anchor}` };

  const entries: FeedNavEntry[] = [
    {
      key: 'home',
      ...feedHref('feed'),
      icon: (
        <svg
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
          />
        </svg>
      ),
    },
    // Shop: always an internal locale-routed link to the Product Page
    // (the purchase surface at `/checkout`) — never a feed-unit anchor,
    // never purchase-surface gated, on every route the shell composes.
    {
      key: 'shop',
      href: '/checkout',
      internal: true,
      icon: (
        <svg
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
          />
        </svg>
      ),
    },
    {
      key: 'faq',
      ...feedHref('post-faq'),
      icon: (
        <svg
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
    // Contact channel (ADR 00-014): the internal Locale-routed Contact
    // Page link, always rendered — an envelope glyph.
    {
      key: 'contact',
      href: '/contact',
      internal: true,
      icon: (
        <svg
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
          />
        </svg>
      ),
    },
    // Purchase surface (ADR 00-004 / plan M0 gate): the prominent item
    // on the mobile bottom band; filtered out below while the gate is
    // closed.
    {
      key: 'cart',
      href: '/checkout',
      gated: true,
      internal: true,
      prominent: true,
      testId: 'nav-cart',
      icon: (
        <svg
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
          />
        </svg>
      ),
    },
  ];

  return entries.filter((entry) => !entry.gated || purchaseSurfaceEnabled);
}

interface FeedNavLinkProps {
  /** The navigation entry to render. */
  entry: FeedNavEntry;
  /** The resolved localized label (`feed.nav.<key>`). */
  label: string;
  /** Layout classes owned by the caller (rail row vs. bottom-band item). */
  className: string;
  /** The icon + label content; the rail and band style it differently. */
  children: ReactNode;
}

/**
 * Implements ADR 03-002 - the shared rendering of a shell navigation
 * entry: external links open in a new tab with `noopener noreferrer`,
 * internal locale-routed entries (purchase surface, Contact Page, and
 * `/{locale}#<anchor>` return links) route through the localized `Link`
 * (Locale prefix preserved, ADR 00-005), and in-feed anchors use a
 * plain anchor. `data-testid` and `aria-label` are driven by the
 * entry, so the Nav Rail and the mobile bottom band can't drift apart.
 */
export function FeedNavLink({
  entry,
  label,
  className,
  children,
}: FeedNavLinkProps) {
  if (entry.external) {
    return (
      <a
        href={entry.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className={className}
      >
        {children}
      </a>
    );
  }
  if (entry.internal) {
    return (
      <Link
        href={entry.href}
        data-testid={entry.testId}
        aria-label={label}
        className={className}
      >
        {children}
      </Link>
    );
  }
  return (
    <a href={entry.href} aria-label={label} className={className}>
      {children}
    </a>
  );
}
