'use client';

import * as React from 'react';
import i18n from '@/components/core/i18n';

export function LocaleDocument(): null {
  React.useEffect(() => {
    const sync = (language: string): void => {
      const isPersian = language.toLowerCase().startsWith('fa');
      document.documentElement.lang = language;
      document.documentElement.dir = isPersian ? 'rtl' : 'ltr';
    };

    sync(i18n.resolvedLanguage ?? i18n.language ?? 'fa-IR');
    i18n.on('languageChanged', sync);
    return () => { i18n.off('languageChanged', sync); };
  }, []);

  return null;
}
