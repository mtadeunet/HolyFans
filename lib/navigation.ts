import { createNavigation } from 'next-intl/navigation';
import { locales, defaultLocale, localeCookie } from './i18n';

export const { Link, redirect, usePathname, useRouter } = createNavigation({
  locales,
  defaultLocale,
  localeCookie,
});
