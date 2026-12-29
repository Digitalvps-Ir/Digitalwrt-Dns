export function latinDigitLocale(locale: string): string {
  return locale.toLowerCase().startsWith('fa') ? 'fa-IR-u-nu-latn' : locale;
}
