import { getRequestConfig } from 'next-intl/server';

export const locales = ['pt', 'en'] as const;
export const defaultLocale = 'pt' as const;
export type Locale = (typeof locales)[number];

/**
 * Implements ADR 00-005: Internationalization — "A visible language switcher
 * lets visitors move between Locales; the choice is expressed by the URL
 * itself (prefixes), not by hidden state."
 *
 * Shared `NEXT_LOCALE` cookie attributes for next-intl's server-side proxy
 * and client-side navigation sync. The URL prefix remains the authoritative
 * Locale choice; the cookie only keeps detection coherent across requests.
 * `Secure` is production-build-only so local HTTP development can still
 * switch Locales, and `HttpOnly` is deliberately absent because next-intl's
 * client navigation must be able to synchronize the cookie during a soft
 * Locale switch.
 */
export const localeCookie = {
  name: 'NEXT_LOCALE',
  secure: process.env.NODE_ENV === 'production',
};

export default getRequestConfig(async ({ requestLocale }) => {
  const locale = (await requestLocale) ?? defaultLocale;
  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
