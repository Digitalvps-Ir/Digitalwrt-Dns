'use client';

import * as React from 'react';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider as MuiThemeProvider } from '@mui/material/styles';
import { prefixer } from 'stylis';
import rtlPlugin from 'stylis-plugin-rtl';
import '@/components/core/i18n';
import { useTranslation } from 'react-i18next';

import { createTheme } from '@/styles/theme/create-theme';

const ltrCache = createCache({ key: 'digitalwrt-ltr', stylisPlugins: [prefixer] });
const rtlCache = createCache({ key: 'digitalwrt-rtl', stylisPlugins: [prefixer, rtlPlugin] });

export interface ThemeProviderProps {
  children: React.ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps): React.JSX.Element {
  const { i18n } = useTranslation();
  const rtl = i18n.dir() === 'rtl';
  const theme = React.useMemo(() => createTheme(rtl ? 'rtl' : 'ltr'), [rtl]);

  return (
    <CacheProvider value={rtl ? rtlCache : ltrCache}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </CacheProvider>
  );
}
