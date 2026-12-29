"use client";

import * as React from 'react';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import { useColorScheme } from '@mui/material/styles';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { MainNav } from '@/components/dashboard/layout/main-nav';
import { SideNav } from '@/components/dashboard/layout/side-nav';
import { useTranslation } from 'react-i18next';
import { navItems } from '@/components/dashboard/layout/config';
import { isNavItemActive } from '@/lib/is-nav-item-active';

interface LayoutProps {
  children: React.ReactNode;
}

export default function ClientLayout({ children }: LayoutProps): React.JSX.Element {
  const engineMode = process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1';
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useTranslation();
  const { setColorScheme } = useColorScheme();
  const [embedded, setEmbedded] = React.useState(engineMode);
  const active = navItems.find((item) => isNavItemActive({ ...item, pathname }));
  const pageTitle = t(active?.title ?? 'Dashboard');

  React.useEffect(() => {
    const active = window.parent !== window && (engineMode || window.sessionStorage.getItem('digitalwrt-luci-embed') === '1');
    document.documentElement.classList.toggle('dw-luci-embedded', active);
    setEmbedded(active);
    return () => { document.documentElement.classList.remove('dw-luci-embedded'); };
  }, [engineMode]);

  React.useEffect(() => {
    if (!embedded) return;
    const syncAppearance = (event: MessageEvent): void => {
      if (event.origin !== window.location.origin || event.source !== window.parent ||
          event.data?.kind !== 'digitalwrt-appearance') return;
      if (event.data.mode === 'light' || event.data.mode === 'dark') setColorScheme(event.data.mode);
    };
    window.addEventListener('message', syncAppearance);
    return () => { window.removeEventListener('message', syncAppearance); };
  }, [embedded, setColorScheme]);

  React.useEffect(() => {
    if (!embedded) return;
    let frame = 0;
    let lastHeight = 0;
    const reportHeight = (): void => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        // The document element includes the iframe viewport. Measuring it can
        // make each parent resize trigger another, larger height report.
        const height = Math.ceil(document.body.scrollHeight);
        if (height < 260 || Math.abs(height - lastHeight) <= 2) return;
        lastHeight = height;
        window.parent.postMessage({ kind: 'digitalwrt-height', height, path: pathname }, window.location.origin);
      });
    };
    const observer = new ResizeObserver(reportHeight);
    observer.observe(document.body);
    const timer = window.setTimeout(reportHeight, 100);
    window.addEventListener('load', reportHeight);
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('load', reportHeight);
    };
  }, [embedded, pathname]);

  return (
    <Box
      sx={{
        bgcolor: 'var(--mui-palette-background-default)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        minHeight: embedded ? 0 : '100%',
      }}
    >
      {embedded ? null : <SideNav />}
      <Box sx={{ display: 'flex', flex: '1 1 auto', flexDirection: 'column', paddingInlineStart: embedded ? 0 : { lg: 'var(--SideNav-width)' } }}>
        {embedded ? (
          <>
            {!engineMode && <Box component="nav" className="dw-embedded-nav-compact" aria-label={t('DigitalWRT DNS navigation')}>
              <select aria-label={t('DigitalWRT DNS navigation')} value={pathname} onChange={(event) => router.push(event.currentTarget.value)}>
                {navItems.map((item) => <option key={item.key} value={item.href}>{t(item.title)}</option>)}
              </select>
            </Box>}
            {engineMode ? null : <Box component="nav" aria-label={t('DigitalWRT DNS navigation')} sx={{ display: 'flex', '@media (max-width: 900px)': { display: 'none' }, gap: 0.5, overflowX: 'auto', scrollbarWidth: 'thin', px: { xs: 1, md: 2 }, py: 1, borderBottom: '1px solid var(--mui-palette-divider)', bgcolor: 'var(--mui-palette-background-paper)' }}>
              {navItems.map((item) => (
                <Box key={item.key} component={Link} href={item.href} aria-current={isNavItemActive({ ...item, pathname }) ? 'page' : undefined}
                  sx={{ flex: '0 0 auto', px: 1.5, py: 0.8, borderRadius: 1.5, textDecoration: 'none', whiteSpace: 'nowrap', fontSize: 13, fontWeight: 600, color: isNavItemActive({ ...item, pathname }) ? '#d34f3e' : 'var(--mui-palette-text-secondary)', bgcolor: isNavItemActive({ ...item, pathname }) ? 'rgba(243,107,87,.1)' : 'transparent' }}>
                  {t(item.title)}
                </Box>
              ))}
            </Box>}
          </>
        ) : <MainNav pageTitle={pageTitle} />}
        <Container maxWidth={false} sx={{ py: embedded ? 1.5 : { xs: 2, md: 3 }, px: embedded ? { xs: 1, md: 2 } : { xs: 2, md: 3 } }}>
          {children}
        </Container>
      </Box>
    </Box>
  );
}
