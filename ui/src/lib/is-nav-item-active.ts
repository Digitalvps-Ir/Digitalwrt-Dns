import type { NavItemConfig } from '@/types/nav';

export function isNavItemActive({
  disabled,
  external,
  href,
  matcher,
  pathname,
}: Pick<NavItemConfig, 'disabled' | 'external' | 'href' | 'matcher'> & { pathname: string }): boolean {
  if (disabled || !href || external) {
    return false;
  }

  const current = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const target = href.length > 1 ? href.replace(/\/+$/, '') : href;

  if (matcher) {
    if (matcher.type === 'startsWith') {
      return current.startsWith(matcher.href.replace(/\/+$/, ''));
    }

    if (matcher.type === 'equals') {
      return current === matcher.href.replace(/\/+$/, '');
    }

    return false;
  }

  return current === target;
}
