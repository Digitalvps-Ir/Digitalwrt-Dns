'use client';

import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { latinDigitLocale } from '@/lib/latin-digit-locale';

interface MobilePagerProps {
  pageIndex: number;
  pageSize: number;
  total: number;
  loading: boolean;
  onChange: (pageIndex: number, pageSize: number) => void;
}

export function MobilePager({ pageIndex, pageSize, total, loading, onChange }: MobilePagerProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const isRtl = i18n.dir() === 'rtl';
  const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const visiblePage = Math.min(pageIndex, lastPage);
  const start = total === 0 ? 0 : visiblePage * pageSize + 1;
  const end = Math.min(total, (visiblePage + 1) * pageSize);
  const format = (value: number): string => value.toLocaleString(latinDigitLocale(i18n.language));

  return (
    <nav className="dw-mobile-pager" aria-label={t('Pagination')}>
      <button type="button" disabled={loading || visiblePage === 0} onClick={() => onChange(visiblePage - 1, pageSize)} aria-label={t('Previous Page')}>{isRtl ? '→' : '←'}</button>
      <span>{format(start)}–{format(end)} / {format(total)}</span>
      <button type="button" disabled={loading || visiblePage >= lastPage} onClick={() => onChange(visiblePage + 1, pageSize)} aria-label={t('Next Page')}>{isRtl ? '←' : '→'}</button>
      <select value={pageSize} onChange={(event) => onChange(0, Number(event.target.value))} aria-label={t('Rows per page')}>
        {[10, 20, 50].map(size => <option value={size} key={size}>{size}</option>)}
      </select>
    </nav>
  );
}
