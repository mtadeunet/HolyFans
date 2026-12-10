/**
 * Implements ADR 00-005: Internationalization and ADR 00-016: Search
 * Surface — direct `generateMetadata` coverage for the Landing Page and the
 * transitional Product Page host. The next-intl server translation function
 * is faked at the framework boundary with deterministic synthetic copy; the
 * page modules' own locale resolution, metadata key selection, template
 * interpolation, route binding, and use of `localizedPageMetadata` run for
 * real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';

const { getTranslationsMock, getRequestConfigMock, getSiteConfigMock } =
  vi.hoisted(() => ({
    getTranslationsMock: vi.fn(),
    getRequestConfigMock: vi.fn((config: unknown) => config),
    getSiteConfigMock: vi.fn(),
  }));

vi.mock('next-intl/server', () => ({
  getRequestConfig: getRequestConfigMock,
  getTranslations: getTranslationsMock,
}));

vi.mock('@/lib/site-config-server', () => ({
  getSiteConfig: getSiteConfigMock,
}));

/** Synthetic secure `www` Canonical Origin used as configuration input. */
const ORIGIN = 'https://www.example.test';

/**
 * Deterministic synthetic metadata copy keyed by message path. The product
 * templates intentionally retain a `{name}` placeholder so interpolation is
 * exercised without asserting any production editorial copy.
 */
const COPY: Record<string, Record<string, string>> = {
  pt: {
    'landing.title': 'HolyFans — título de pesquisa PT',
    'landing.description': 'Descrição PT da landing.',
    'product.title': 'Produto PT {name}',
    'product.description': 'Descrição PT de {name}.',
    'shared.og_image_alt': 'Imagem social PT de {name}',
    'shared.home': 'Início',
    title: 'Comprar PT',
    subtitle: 'Subtítulo PT',
  },
  en: {
    'landing.title': 'HolyFans — EN search title',
    'landing.description': 'EN landing description.',
    'product.title': 'EN product {name}',
    'product.description': 'EN description of {name}.',
    'shared.og_image_alt': 'EN social image of {name}',
    'shared.home': 'Home',
    title: 'Buy EN',
    subtitle: 'EN subtitle',
  },
};

/**
 * Reset the module registry, configure the Canonical Origin, and install the
 * deterministic translation lookup before importing a page module.
 */
async function preparePageModules(): Promise<void> {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', ORIGIN);
  getTranslationsMock.mockReset();
  getSiteConfigMock.mockReset();
  getSiteConfigMock.mockResolvedValue({
    chrome: {
      header: true,
      footer: true,
      mobileStickyCta: true,
      promotionBar: true,
    },
    stock: {
      'nsr-female-m': true,
      'nsr-female-l': false,
    },
  });
  getTranslationsMock.mockImplementation(
    async ({ locale }: { locale: 'pt' | 'en'; namespace: string }) => {
      return (key: string, values?: Record<string, unknown>) => {
        const template = COPY[locale][key];
        if (template === undefined) {
          throw new Error(`missing synthetic metadata copy: ${locale}/${key}`);
        }
        return template.replace(
          /\{name\}/g,
          values?.name === undefined ? '' : String(values.name)
        );
      };
    }
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', undefined);
  vi.stubEnv('PURCHASE_SURFACE_ENABLED', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('page generateMetadata output shape (ADR 00-016)', () => {
  it('landing pt metadata is self-canonical, absolute-titled, and exactly pt/en/x-default cross-linked', async () => {
    await preparePageModules();
    const { generateMetadata } = await import('@/app/[locale]/page');

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: 'pt' }),
    });

    expect(getTranslationsMock).toHaveBeenCalledWith({
      locale: 'pt',
      namespace: 'metadata',
    });
    expect(metadata.title).toEqual({
      absolute: 'HolyFans — título de pesquisa PT',
    });
    expect(metadata.alternates?.canonical).toBe(`${ORIGIN}/pt`);
    expect(metadata.alternates?.languages).toEqual({
      pt: `${ORIGIN}/pt`,
      en: `${ORIGIN}/en`,
      'x-default': `${ORIGIN}/pt`,
    });
    expect(metadata.openGraph).toMatchObject({
      url: `${ORIGIN}/pt`,
      title: 'HolyFans — título de pesquisa PT',
      locale: 'pt_PT',
      alternateLocale: ['en_US'],
    });
  });

  it('checkout en metadata is self-canonical and exactly pt/en/x-default cross-linked', async () => {
    await preparePageModules();
    const { generateMetadata } = await import('@/app/[locale]/checkout/page');

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: 'en' }),
    });

    expect(getTranslationsMock).toHaveBeenCalledWith({
      locale: 'en',
      namespace: 'metadata',
    });
    expect(typeof metadata.title).toBe('string');
    expect(metadata.alternates?.canonical).toBe(`${ORIGIN}/en/checkout`);
    expect(metadata.alternates?.languages).toEqual({
      pt: `${ORIGIN}/pt/checkout`,
      en: `${ORIGIN}/en/checkout`,
      'x-default': `${ORIGIN}/pt/checkout`,
    });
    expect(metadata.openGraph).toMatchObject({
      url: `${ORIGIN}/en/checkout`,
      locale: 'en_US',
      alternateLocale: ['pt_PT'],
    });
  });

  it('derives Product JSON-LD price, availability, URLs, and localized copy from authoritative inputs', async () => {
    await preparePageModules();
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const { default: CheckoutPage } =
      await import('@/app/[locale]/checkout/page');

    const element = await CheckoutPage({
      params: Promise.resolve({ locale: 'en' }),
    });
    const fragment = element as ReactElement<{ children?: unknown }>;
    const children = fragment.props.children;
    const jsonLdElement = (Array.isArray(children) ? children[0] : children) as
      ReactElement<{ data: Record<string, unknown>[] }> | undefined;
    const [product, breadcrumbs] = jsonLdElement?.props.data ?? [];

    expect(product).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Product',
      '@id': `${ORIGIN}/en/checkout#nossa-senhora-da-rosa`,
      name: 'Nossa Senhora da Rosa',
      description: 'EN description of Nossa Senhora da Rosa.',
      brand: { '@type': 'Brand', name: 'HolyFans' },
    });
    expect(product.image).toEqual([
      `${ORIGIN}/images/product-female-1.jpg`,
      `${ORIGIN}/images/product-female-2.jpg`,
      `${ORIGIN}/images/product-female-3.jpg`,
      `${ORIGIN}/images/product-female-4.jpg`,
    ]);

    // The medium Variant is Stock-Flagged in the fake Site Config while the
    // large Variant is not, proving availability follows the same per-Variant
    // purchasability composition as the page instead of a static claim.
    expect(product.offers).toEqual([
      expect.objectContaining({
        '@type': 'Offer',
        url: `${ORIGIN}/en/checkout`,
        priceCurrency: 'EUR',
        price: 90,
        availability: 'https://schema.org/OutOfStock',
        sku: 'nsr-female-m',
      }),
      expect.objectContaining({
        '@type': 'Offer',
        url: `${ORIGIN}/en/checkout`,
        priceCurrency: 'EUR',
        price: 90,
        availability: 'https://schema.org/InStock',
        sku: 'nsr-female-l',
      }),
    ]);

    // The compare-at price is merchandising context, never the schema.org
    // offer price. Neither the field nor its value may leak into Product
    // structured data.
    expect(JSON.stringify(product)).not.toContain('compareAtPrice');
    expect(JSON.stringify(product)).not.toContain('120');

    expect(breadcrumbs).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { position: 1, item: `${ORIGIN}/en` },
        { position: 2, item: `${ORIGIN}/en/checkout` },
      ],
    });
  });

  it('marks both post-checkout session landings noindex and nofollow', async () => {
    await preparePageModules();
    const { metadata: successMetadata } =
      await import('@/app/[locale]/checkout/success/page');
    const { metadata: cancelMetadata } =
      await import('@/app/[locale]/checkout/cancel/page');

    expect(successMetadata.robots).toEqual({ index: false, follow: false });
    expect(cancelMetadata.robots).toEqual({ index: false, follow: false });
  });
});
