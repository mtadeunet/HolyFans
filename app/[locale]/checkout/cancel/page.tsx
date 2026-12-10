import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Link } from '@/lib/navigation';
import { getTranslations } from 'next-intl/server';
import { isPurchaseSurfaceEnabled } from '@/lib/purchase-surface';
import TestModeBanner from '@/components/ui/test-mode-banner';

/**
 * Implements ADR 00-016: Search Surface — PSP-return session landings are
 * not crawlable content: the cancel page only confirms an abandoned
 * hosted-checkout attempt, so both indexing and link-following are
 * disabled for this terminal outcome page.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Locale-prefixed post-checkout cancel page.
 *
 * Implements ADR 00-004: Commerce and Checkout - the shopper abandoned the
 * PSP-hosted page; the Cart was never charged and is preserved in the
 * browser (client-side Cart, ADR 00-004).
 *
 * Behind the same fail-closed `PURCHASE_SURFACE_ENABLED` gate as the
 * checkout page: `notFound()` when the flag is unset.
 *
 * @returns The localized "checkout canceled" state.
 */
export default async function CheckoutCancelPage() {
  const t = await getTranslations('purchase.cancel_page');

  if (!isPurchaseSurfaceEnabled()) {
    notFound();
  }

  return (
    <main className="min-h-screen">
      <TestModeBanner />
      {/* Implements ADR 03-003: the classic Header is `sticky` and now
          occupies flow height (h-16/md:h-20) it previously overlaid —
          the leading padding subtracts it so the rendered top spacing
          stays identical to the fixed-header era. */}
      <section className="pb-16 pt-0 md:pb-24 md:pt-4 lg:pb-32 lg:pt-12 bg-background">
        <div className="container">
          <div className="max-w-2xl mx-auto text-center space-y-8">
            <div className="w-20 h-20 bg-border rounded-full flex items-center justify-center mx-auto">
              <svg
                className="w-10 h-10 text-text-secondary"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <h1 className="text-3xl md:text-4xl font-serif text-text-primary">
              {t('title')}
            </h1>
            <div className="bg-surface rounded-xl p-6 border-2 border-accent/20">
              <p className="text-text-secondary">{t('description')}</p>
            </div>
            {/* Locale prefix is applied by lib/navigation's Link
                (ADR 00-005) — no manual `/{locale}` interpolation. */}
            <Link href="/checkout" className="btn-primary inline-block">
              {t('back_to_checkout')}
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
