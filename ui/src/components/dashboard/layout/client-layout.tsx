"use client";

import * as React from 'react';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import { usePathname } from 'next/navigation';
import { MainNav } from '@/components/dashboard/layout/main-nav';
import { SideNav } from '@/components/dashboard/layout/side-nav';
import { useTranslation } from 'react-i18next';
import { navItems } from '@/components/dashboard/layout/config';
import { isNavItemActive } from '@/lib/is-nav-item-active';

interface LayoutProps {
  children: React.ReactNode;
}

export default function ClientLayout({ children }: LayoutProps): React.JSX.Element {
  const pathname = usePathname();
  const { t, i18n } = useTranslation();
  const rtl = i18n.dir() === 'rtl';
  const active = navItems.find((item) => isNavItemActive({ ...item, pathname }));
  const pageTitle = t(active?.title ?? 'Dashboard');

  return (
    <Box
      sx={{
        bgcolor: 'var(--mui-palette-background-default)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        minHeight: '100%',
      }}
    >
      <SideNav />
      <Box sx={{ display: 'flex', flex: '1 1 auto', flexDirection: 'column', pl: { lg: rtl ? 0 : 'var(--SideNav-width)' }, pr: { lg: rtl ? 'var(--SideNav-width)' : 0 } }}>
        <MainNav pageTitle={pageTitle} />
        <Container maxWidth={false} sx={{ py: '32px' }}>
          {children}
        </Container>
      </Box>
    </Box>
  );
}
