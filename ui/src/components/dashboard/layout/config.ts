import type { NavItemConfig } from '@/types/nav';
import { paths } from '@/paths';

export const navItems = [
  { key: 'dashboard', title: 'Dashboard', href: paths.dashboard.dashboard, icon: 'QueryStats'},
  { key: 'query-log', title: 'Query Log', href: paths.dashboard.queryLog, icon: 'EventNote' },
  { key: 'upstream-servers', title: 'Upstream Servers', href: paths.dashboard.upstreamServers, icon: 'Dns' },
  { key: 'devices', title: 'Clients', href: paths.dashboard.clients, icon: 'Devices' },
  { key: 'log', title: 'Log', href: paths.dashboard.log, icon: 'Article' },
  { key: 'terminal', title: 'Terminal', href: paths.dashboard.term, icon: 'Terminal' },
  { key: 'settings', title: 'Settings', href: paths.dashboard.settings, icon: 'Settings' },
] satisfies NavItemConfig[];
