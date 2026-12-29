'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import Alert from '@mui/material/Alert';

import { paths } from '@/paths';
import { logger } from '@/lib/default-logger';
import { useUser } from '@/hooks/use-user';

export interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps): React.JSX.Element | null {
  const router = useRouter();
  const { user, error, isLoading } = useUser();
  const [isChecking, setIsChecking] = React.useState<boolean>(true);

  const checkPermissions = async (): Promise<void> => {
    if (isLoading) {
      return;
    }

    if (error) {
      setIsChecking(false);
      return;
    }

    if (!user) {
      if (process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1') {
        setIsChecking(false);
        return;
      }
      logger.debug('[AuthGuard]: User is not logged in, redirecting to sign in');
      router.replace(paths.auth.signIn);
      return;
    }

    setIsChecking(false);
  };

  React.useEffect(() => {
    checkPermissions().catch(() => {
      // noop
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Expected
  }, [user, error, isLoading]);

  if (isChecking) {
    return null;
  }

  if (error) {
    return <Alert severity="error">{process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1' ? <a href="/cgi-bin/luci/">نشست LuCI معتبر نیست؛ دوباره وارد پنل مودم شوید</a> : error}</Alert>;
  }

  if (!user && process.env.NEXT_PUBLIC_DW_LUCI_MODE === '1') {
    return <Alert severity="warning"><a href="/cgi-bin/luci/">ورود به پنل مودم</a></Alert>;
  }

  return <React.Fragment>{children}</React.Fragment>;
}
