"use client";

import * as React from 'react';

import '@/styles/global.css';

import { UserProvider } from '@/contexts/user-context';
import { LocalizationProvider } from '@/components/core/localization-provider';
import { ThemeProvider } from '@/components/core/theme-provider/theme-provider';
import { LocaleDocument } from '@/components/core/locale-document';

interface LayoutProps {
  children: React.ReactNode;
}

export default function Layout({ children }: LayoutProps): React.JSX.Element {
  return (
    <html lang="fa-IR" dir="rtl">
      {typeof document !== 'undefined' && document.title ? <head><title>{document.title}</title></head> : null}
      <body>
        <LocalizationProvider>
          <UserProvider>
            <ThemeProvider><LocaleDocument />{children}</ThemeProvider>
          </UserProvider>
        </LocalizationProvider>
      </body>
    </html>
  );
}
