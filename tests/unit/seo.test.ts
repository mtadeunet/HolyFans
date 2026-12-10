/**
 * Implements ADR 00-005: Internationalization — "SEO parity is provided
 * through per-Locale metadata and hreflang cross-linking" — and ADR
 * 00-016: Search Surface. Covers the shared SEO helper contract: canonical
 * Locale URLs, exact `pt`/`en`/`x-default` alternates, the landing's
 * absolute-title branch, composed social titles, and BreadcrumbList URLs.
 *
 * The Canonical Origin is controlled as a test environment input and every
 * assertion uses a concrete synthetic expected URL. Expected values are
 * deliberately never derived back out of `SITE_CONFIG`, which would make the
 * test tautological.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Synthetic secure `www` Canonical Origin used as configuration input. */
const ORIGIN = 'https://www.example.test';

/**
 * Import `lib/seo` with a deterministic Canonical Origin. `SITE_CONFIG.url`
 * is read at module evaluation time, so each test resets the module registry
 * before configuring the environment and importing the unit under test.
 *
 * @returns The freshly evaluated SEO helper module.
 */
async function importSeo() {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', ORIGIN);
  return import('@/lib/seo');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('SEO helpers (ADR 00-016)', () => {
  it('resolves shipped Locales and rejects unsupported Locales as programming errors', async () => {
    const { resolveLocale } = await importSeo();

    expect(resolveLocale('pt')).toBe('pt');
    expect(resolveLocale('en')).toBe('en');
    expect(() => resolveLocale('fr')).toThrow(TypeError);
  });

  it('builds absolute Locale route URLs against the concrete configured origin', async () => {
    const { localizedRouteUrl } = await importSeo();

    expect(localizedRouteUrl('pt')).toBe('https://www.example.test/pt');
    expect(localizedRouteUrl('en', '/checkout')).toBe(
      'https://www.example.test/en/checkout'
    );
  });

  it('normalizes trailing slashes in the configured Canonical Origin exactly once', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://www.example.test///');
    const { localizedRouteUrl } = await import('@/lib/seo');

    expect(localizedRouteUrl('pt', '/contact')).toBe(
      'https://www.example.test/pt/contact'
    );
  });

  it('cross-links exactly pt/en hreflang entries with x-default at pt', async () => {
    const { hreflangAlternates } = await importSeo();

    const languages = hreflangAlternates('/contact');
    expect(Object.keys(languages).sort()).toEqual(['en', 'pt', 'x-default']);
    expect(languages).toEqual({
      pt: 'https://www.example.test/pt/contact',
      en: 'https://www.example.test/en/contact',
      'x-default': 'https://www.example.test/pt/contact',
    });
  });

  it('composes nested-page canonical, social, and alternate metadata from one localized input', async () => {
    const { localizedPageMetadata } = await importSeo();

    const metadata = localizedPageMetadata({
      locale: 'en',
      route: '/checkout',
      title: 'A product search title',
      description: 'A premium product description.',
      imageAlt: 'White devotional t-shirt',
    });

    expect(metadata.alternates?.canonical).toBe(
      'https://www.example.test/en/checkout'
    );
    expect(metadata.alternates?.languages).toEqual({
      pt: 'https://www.example.test/pt/checkout',
      en: 'https://www.example.test/en/checkout',
      'x-default': 'https://www.example.test/pt/checkout',
    });
    expect(metadata.title).toBe('A product search title');
    expect(metadata.openGraph).toMatchObject({
      url: 'https://www.example.test/en/checkout',
      title: 'A product search title | HolyFans',
      locale: 'en_US',
      alternateLocale: ['pt_PT'],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'A product search title | HolyFans',
    });
  });

  it('uses the landing absolute-title branch without appending the brand template', async () => {
    const { localizedPageMetadata } = await importSeo();

    const metadata = localizedPageMetadata({
      locale: 'pt',
      route: '',
      title: 'HolyFans — camisolas cristãs premium',
      description: 'Camisolas cristãs premium feitas em Portugal.',
      imageAlt: 'Camisola devocional branca',
      absoluteTitle: true,
    });

    expect(metadata.title).toEqual({
      absolute: 'HolyFans — camisolas cristãs premium',
    });
    expect(metadata.alternates?.canonical).toBe('https://www.example.test/pt');
    expect(metadata.alternates?.languages).toEqual({
      pt: 'https://www.example.test/pt',
      en: 'https://www.example.test/en',
      'x-default': 'https://www.example.test/pt',
    });
    expect(metadata.openGraph).toMatchObject({
      url: 'https://www.example.test/pt',
      title: 'HolyFans — camisolas cristãs premium',
      locale: 'pt_PT',
      alternateLocale: ['en_US'],
    });
    expect(metadata.twitter).toMatchObject({
      title: 'HolyFans — camisolas cristãs premium',
    });
  });

  it('keeps BreadcrumbList URLs on the same canonical Locale routes', async () => {
    const { breadcrumbJsonLd } = await importSeo();

    expect(
      breadcrumbJsonLd({
        locale: 'pt',
        route: '/contact',
        homeLabel: 'Início',
        currentLabel: 'Contacto',
      })
    ).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { position: 1, item: 'https://www.example.test/pt' },
        { position: 2, item: 'https://www.example.test/pt/contact' },
      ],
    });
  });
});
