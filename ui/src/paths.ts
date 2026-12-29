const engineMode = process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1';
const root = engineMode ? '/engine' : '/dashboard';

export const paths = {
  home: engineMode ? '/engine' : '/',
  auth: { signIn: '/auth/sign-in'},
  dashboard: {
    dashboard: root,
    queryLog: `${root}/query-log`,
    upstreamServers: `${root}/upstream-servers`,
    clients: `${root}/clients`,
    settings: `${root}/settings`,
    log: `${root}/log`,
    term: `${root}/term`,
  },
  errors: { notFound: '/errors/not-found' },
} as const;
