import * as React from 'react';

import { AuthGuard } from '@/components/auth/auth-guard';
import { EngineWorkspace } from '@/components/engine/workspace';

export default function Layout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <AuthGuard><EngineWorkspace>{children}</EngineWorkspace></AuthGuard>;
}
