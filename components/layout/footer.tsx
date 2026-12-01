'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Link } from '@/lib/navigation';

/**
 * Classic site footer — non-landing chrome only (suppressed on the Feed
 * Shell routes by `ChromeFrame`, like the Header).
 *
 * Implements ADR 03-001: Design System and Visual Identity — the
 * canonical light scheme carries the footer: white surface, near-black
 * headings, light-gray secondary copy, and the bright blue accent for
 * interactive affordances.
 *
 * Only real, working destinations render here: the Contact Page link
 * routes through `lib/navigation`'s locale-aware `Link` (ADR 00-005),
 * and the Instagram icon renders only when the owner supplies
 * `NEXT_PUBLIC_INSTAGRAM_URL` — no `#` placeholders, no newsletter
 * capture (no backend exists for it), no legal links until the
 * localized legal routes land.
 */
export default function Footer() {
  const t = useTranslations('footer');

  // Owner-supplied profile URL (env config, never a tracked identifier —
  // ADR 00-007). Unset or empty: the icon is omitted entirely rather
  // than linking a dead `#`.
  const instagramUrl = process.env.NEXT_PUBLIC_INSTAGRAM_URL;

  return (
    <footer className="bg-surface text-text-primary border-t border-border">
      <div className="container section-spacing">
        <div className="flex flex-col gap-10 md:flex-row md:justify-between">
          {/* Brand Column — the real full logo mark, same asset and alt
              conventions as the Header. */}
          <div className="space-y-4 max-w-sm">
            <Image
              src="/logo/logo-full.png"
              alt="HolyFans"
              width={806}
              height={280}
              quality={95}
              className="h-10 w-auto"
            />
            {/* Tagline — the removed script face falls back to the
                default sans in the secondary-copy role (ADR 03-001). */}
            <h3 className="font-sans text-text-secondary text-lg">
              {t('brand_story')}
            </h3>
            <p className="text-text-secondary text-sm leading-relaxed">
              {t('brand_description')}
            </p>
            {instagramUrl && (
              <div className="flex space-x-4">
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-8 h-8 bg-primary/10 text-primary rounded-full flex items-center justify-center hover:bg-primary/20 transition-colors"
                  aria-label="Instagram"
                >
                  <svg
                    className="w-4 h-4"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zM5.838 12a6.162 6.162 0 1112.324 0 6.162 6.162 0 01-12.324 0zM12 16a4 4 0 110-8 4 4 0 010 8zm4.965-10.405a1.44 1.44 0 112.881.001 1.44 1.44 0 01-2.881-.001z" />
                  </svg>
                </a>
              </div>
            )}
          </div>

          {/* Customer Care Column — only destinations that exist. */}
          <div className="space-y-4">
            <h4 className="font-semibold text-text-primary">
              {t('customer_care.title')}
            </h4>
            <ul className="space-y-2">
              <li>
                <Link
                  href="/contact"
                  className="text-text-secondary hover:text-primary transition-colors text-sm"
                >
                  {t('customer_care.contact')}
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-border">
        <div className="container py-6">
          <p className="text-text-secondary text-sm">{t('copyright')}</p>
        </div>
      </div>
    </footer>
  );
}
