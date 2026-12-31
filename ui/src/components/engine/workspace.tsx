'use client';

import * as React from 'react';
import { useColorScheme } from '@mui/material/styles';
import DashboardOutlined from '@mui/icons-material/DashboardOutlined';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import DevicesOutlined from '@mui/icons-material/DevicesOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import TerminalOutlined from '@mui/icons-material/TerminalOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import ManageSearchOutlined from '@mui/icons-material/ManageSearchOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import '@/styles/engine-workspace.css';

export const engineRoutes = {
  dashboard: { path: '/engine', title: ['داشبورد', 'Overview'], icon: DashboardOutlined },
  'query-log': { path: '/engine/query-log', title: ['درخواست‌ها', 'Requests'], icon: ManageSearchOutlined },
  'upstream-servers': { path: '/engine/upstream-servers', title: ['بالادستی‌ها', 'Upstreams'], icon: DnsOutlined },
  clients: { path: '/engine/clients', title: ['دستگاه‌ها', 'Clients'], icon: DevicesOutlined },
  log: { path: '/engine/log', title: ['گزارش‌ها', 'Logs'], icon: DescriptionOutlined },
  term: { path: '/engine/term', title: ['ترمینال', 'Terminal'], icon: TerminalOutlined },
  settings: { path: '/engine/settings', title: ['تنظیمات', 'Settings'], icon: SettingsOutlined },
} as const;

export function useEngineLanguage() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'fa-IR';
  const rtl = locale.startsWith('fa');
  return { locale, rtl, label: (fa: string, en: string) => rtl ? fa : en };
}

export function EngineWorkspace({ children }: { children: React.ReactNode }) {
  const pathname = usePathname().replace(/\/$/, '');
  const { rtl, label } = useEngineLanguage();
  const { mode, systemMode, setMode } = useColorScheme();
  const embedded = typeof window !== 'undefined' && window.parent !== window && process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1';
  const surface = React.useRef<HTMLDivElement>(null);
  const [dirty, setDirty] = React.useState(false);

  React.useLayoutEffect(() => {
    document.documentElement.classList.toggle('dw-luci-embedded', embedded);
    return () => { document.documentElement.classList.remove('dw-luci-embedded'); };
  }, [embedded]);

  React.useEffect(() => {
    if (embedded) return;
    function draft(event: Event) { setDirty((event as CustomEvent<boolean>).detail === true); }
    window.addEventListener('digitalwrt-draft-state', draft);
    return () => window.removeEventListener('digitalwrt-draft-state', draft);
  }, [embedded]);

  React.useEffect(() => {
    if (embedded || !dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [embedded, dirty]);

  function guardNavigation(event: { preventDefault: () => void }) {
    if (dirty && !window.confirm(label('پیش‌نویس ذخیره نشده است. از این صفحه خارج می‌شوید؟', 'Leave without saving the draft?'))) {
      event.preventDefault();
    }
  }

  React.useEffect(() => {
    if (!embedded || !surface.current) return;
    let frame = 0;
    let lastHeight = 0;
    const element = surface.current;
    function report() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!element.querySelector('[data-dwd-content-ready="true"]')) return;
        const height = Math.max(260, Math.ceil(element.getBoundingClientRect().height));
        if (Math.abs(height - lastHeight) <= 2) return;
        lastHeight = height;
        window.parent.postMessage({ kind: 'digitalwrt-height', height, path: pathname }, window.location.origin);
      });
    }
    function appearance(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== window.parent ||
          event.data?.kind !== 'digitalwrt-appearance') return;
      if (event.data.mode === 'light' || event.data.mode === 'dark') setMode(event.data.mode);
    }
    const observer = new ResizeObserver(report);
    observer.observe(element);
    const readiness = new MutationObserver(report);
    readiness.observe(element, { attributes: true, subtree: true, attributeFilter: ['data-dwd-content-ready'] });
    report();
    window.addEventListener('message', appearance);
    // Request appearance again once this listener is ready.
    window.parent.postMessage({ kind: 'digitalwrt-ready' }, window.location.origin);
    return () => {
      observer.disconnect();
      readiness.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('message', appearance);
    };
  }, [embedded, pathname, setMode]);

  const dark = (mode === 'system' ? systemMode : mode) === 'dark';
  const ThemeIcon = dark ? LightModeOutlined : DarkModeOutlined;
  const themeLabel = dark ? label('حالت روشن', 'Light mode') : label('حالت تیره', 'Dark mode');
  return <div ref={surface} className="dwd-workspace" data-dwd-mode={dark ? 'dark' : 'light'} dir={rtl ? 'rtl' : 'ltr'}>
    {!embedded && <header className="dwd-chrome">
      <div className="dwd-brand-row">
        <Link className="dwd-brand" href="/engine" onNavigate={guardNavigation} aria-label="DigitalWRT DNS">
          <span className="dwd-brand-mark"><DnsOutlined aria-hidden="true" /></span>
          <strong dir="ltr">DigitalWRT <span>DNS</span></strong>
        </Link>
        <Button className="dwd-theme-button" aria-label={themeLabel} title={themeLabel}
          onClick={() => setMode(dark ? 'light' : 'dark')}>
          <ThemeIcon aria-hidden="true" />
        </Button>
      </div>
      <nav className="dwd-nav" aria-label={label('بخش‌های DigitalWRT DNS', 'DigitalWRT DNS navigation')}>
        {Object.values(engineRoutes).map(route => {
          const Icon = route.icon;
          return <Link key={route.path} href={route.path} prefetch={false} onNavigate={guardNavigation} aria-current={pathname === route.path ? 'page' : undefined}>
            <Icon aria-hidden="true" /><span>{label(route.title[0], route.title[1])}</span>
          </Link>;
        })}
      </nav>
    </header>}
    <main className="dwd-main">{children}</main>
  </div>;
}
