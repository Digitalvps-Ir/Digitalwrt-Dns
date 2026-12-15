'use client';

import * as React from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider as MuiThemeProvider } from '@mui/material/styles';
import '@/components/core/i18n';
import { useTranslation } from 'react-i18next';

import { createTheme } from '@/styles/theme/create-theme';

export interface ThemeProviderProps {
  children: React.ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps): React.JSX.Element {
  const { i18n } = useTranslation();
  const theme = createTheme(i18n.dir() === 'rtl' ? 'rtl' : 'ltr');

  return (
    <MuiThemeProvider theme={theme}>
      <CssBaseline />
      {children}
    </MuiThemeProvider>
  );
}
