"use client";

import * as React from 'react';
import { config } from '@/config';
import { WebTerminal } from '@/components/dashboard/term/terminal';
import { useTranslation } from 'react-i18next';


export default function Page(): React.JSX.Element {

  const { t } = useTranslation();

  React.useEffect(() => {
    document.title = `${t('Terminal')} | ${t('Dashboard')} | ${config.site.name}`;
  }, [t]);

  return (
    <WebTerminal />
  );
}
