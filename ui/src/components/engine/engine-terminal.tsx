'use client';

import * as React from 'react';
import LockOutlined from '@mui/icons-material/LockOutlined';
import OpenInNewOutlined from '@mui/icons-material/OpenInNewOutlined';
import TerminalOutlined from '@mui/icons-material/TerminalOutlined';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEngineLanguage } from './workspace';

const terminalPort = '7681';

export function EngineTerminal(): React.JSX.Element {
  const { label } = useEngineLanguage();
  const [endpoint, setEndpoint] = React.useState<string>();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (window.location.protocol !== 'https:') return;
    const url = new URL(window.location.origin);
    url.port = terminalPort;
    setEndpoint(url.href);
  }, []);

  return <section className="dwd-console" aria-labelledby="router-terminal-title">
    <header className="dwd-console-head">
      <h2 id="router-terminal-title"><TerminalOutlined aria-hidden="true" />{label('کنسول مودم', 'Router console')}</h2>
      <Badge><i aria-hidden="true" />{open ? label('نشست باز است', 'Session open') : label('نشست بسته است', 'Session closed')}</Badge>
    </header>
    <p className="dwd-console-note"><LockOutlined aria-hidden="true" />
      {endpoint ? label('با حساب سیستم مودم وارد شوید. با بستن نشست، اتصال قطع می‌شود.', 'Sign in with the router’s system account. Closing the session disconnects it.')
        : label('برای اتصال به ترمینال، پنل را با HTTPS باز کنید.', 'Open the panel over HTTPS to connect to the terminal.')}
    </p>
    {endpoint && <div className="dwd-console-tools">
      <Button variant={open ? 'outline' : 'default'} onClick={() => setOpen(!open)}>{open ? label('قطع نشست', 'Disconnect') : label('شروع نشست', 'Start session')}</Button>
      {open && <a className="dwd-terminal-link" href={endpoint} target="_blank" rel="noopener noreferrer">
        <OpenInNewOutlined aria-hidden="true" />{label('باز کردن در تب جدا', 'Open in new tab')}
      </a>}
    </div>}
    {open && endpoint && <iframe className="dw-pty-frame" src={endpoint} title={label('نشست تعاملی مودم', 'Interactive router session')} referrerPolicy="no-referrer" />}
  </section>;
}
