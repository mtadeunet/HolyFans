import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import FeedPosts from '@/components/feed/feed-posts';
import FeedShell from '@/components/feed/feed-shell';
import JsonLd from '@/components/seo/json-ld';
import { locales } from '@/lib/i18n';
import { PRODUCT, SITE_CONFIG } from '@/lib/constants';
import { getManagedStore } from '@/lib/managed-store';
import type { ModelProfile } from '@/lib/profiles';
import { readProfiles } from '@/lib/profiles-server';
import { isPurchaseSurfaceEnabled } from '@/lib/purchase-surface';
import {
  absoluteAssetUrl,
  localizedPageMetadata,
  resolveLocale,
} from '@/lib/seo';
import { getSiteConfig } from '@/lib/site-config-server';

interface LandingPageMetadataProps {
  /** Next.js 16 dynamic params — a Promise resolved at request time. */
  params: Promise<{ locale: string }>;
}

/**
 * Implements ADR 00-005: Internationalization — "SEO parity is provided
 * through per-Locale metadata and hreflang cross-linking (with an
 * `x-default` entry pointing at the Primary Locale tree)."
 *
 * Landing metadata uses an absolute title because the catalog string is
 * already the complete brand-plus-primary-keyword title; nested pages use
 * the root page-title-plus-brand template instead. Shared social alt copy
 * follows ADR 00-016's catalog-template rule by interpolating the
 * authoritative `PRODUCT.name` rather than hard-coding it.
 *
 * @param params - Dynamic route params carrying the Locale prefix.
 * @returns Localized canonical, hreflang, OpenGraph, and Twitter metadata.
 */
export async function generateMetadata({
  params,
}: LandingPageMetadataProps): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: 'metadata' });

  return localizedPageMetadata({
    locale,
    route: '',
    title: t('landing.title'),
    description: t('landing.description'),
    imageAlt: t('shared.og_image_alt', { name: PRODUCT.name }),
    absoluteTitle: true,
  });
}

/**
 * Implements ADR 03-002: Landing Page Composition — Three-Column Feed
 * Shell with Simplified Purchase Surface - "The Locale landing roots
 * and the purchase route are composed as a Feed Shell — a three-column
 * layout consisting of a Nav Rail (left), a Feed Surface (center), and
 * a Suggestions Rail (right)."
 *
 * The Locale landing root: renders the Feed Shell with the authored
 * Post Card scroll as the Feed Surface's occupant, the Site Config
 * section/chrome toggles, the filesystem Model Profiles merged with
 * their managed-store overlays (ADR 03-004), and the
 * server-evaluated, fail-closed purchase-surface gate threaded
 * through.
 */
export default async function HomePage() {
  const { sections, chrome, stock } = await getSiteConfig();
  const purchaseSurfaceEnabled = isPurchaseSurfaceEnabled();
  const tMetadata = await getTranslations('metadata');

  // Implements ADR 03-004: Model Profiles — the profile set is the
  // filesystem (`public/images/profiles/<slug>/` folders — the post
  // set too, one post per non-`profile*` image file) overlaid with
  // the managed store's `profile:<slug>` sparse documents, read at
  // request time so the operator's edits take effect without a
  // rebuild. Fail-closed like every store consumer (ADR 00-002): an
  // unconfigured store or a failed read renders no profile posts —
  // the landing is never a crash. `FeedPosts` owns the enabled
  // filter — an unpublished profile's posts render nowhere, matching
  // the profile route's not-found posture.
  let profiles: ModelProfile[] = [];
  const store = getManagedStore();
  if (store !== null) {
    try {
      profiles = await readProfiles(store);
    } catch (error) {
      console.error('[profiles] store read failed:', error);
    }
  }

  const organizationAndWebsiteJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: SITE_CONFIG.name,
        url: absoluteAssetUrl('/'),
        logo: absoluteAssetUrl('/logo/logo-mark.png'),
      },
      {
        '@type': 'WebSite',
        name: SITE_CONFIG.name,
        url: absoluteAssetUrl('/'),
        inLanguage: [...locales],
      },
    ],
  };

  return (
    <>
      <JsonLd data={organizationAndWebsiteJsonLd} />
      <FeedShell
        chrome={chrome}
        purchaseSurfaceEnabled={purchaseSurfaceEnabled}
        stockFlags={stock}
      >
        {/* The feed composition has no stable editorial hero unit — its
            first card is shuffled profile content — so the landing's single
            h1 uses the design system's existing `sr-only` utility rather
            than forcing a visually inconsistent heading into a Post Card. */}
        <h1 className="sr-only">{tMetadata('landing.heading')}</h1>
        <FeedPosts
          sections={sections}
          purchaseSurfaceEnabled={purchaseSurfaceEnabled}
          profiles={profiles}
        />
      </FeedShell>
    </>
  );
}
