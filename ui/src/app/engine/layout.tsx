import * as React from 'react';
import GlobalStyles from '@mui/material/GlobalStyles';
import { AuthGuard } from '@/components/auth/auth-guard';
import ClientLayout from '@/components/dashboard/layout/client-layout';

export default function Layout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <AuthGuard>
    <GlobalStyles styles={{ body: {
      '--SideNav-width': '260px', '--SideNav-zIndex': 1100,
      '--MainNav-height': '65px', '--MobileNav-width': '300px', '--MobileNav-zIndex': 1100,
    } }} />
    <ClientLayout>{children}</ClientLayout>
  </AuthGuard>;
}
