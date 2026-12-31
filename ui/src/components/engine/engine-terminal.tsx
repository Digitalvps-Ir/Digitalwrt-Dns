'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';

const terminalPort = '7681';

export function EngineTerminal(): React.JSX.Element {
  const [endpoint, setEndpoint] = React.useState<string>();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (window.location.protocol !== 'https:') return;
    const url = new URL(window.location.origin);
    url.port = terminalPort;
    setEndpoint(url.href);
  }, []);

  return (
    <section className="dw-terminal-page dw-pty-page" aria-label="ترمینال مودم">
      <header className="dw-terminal-header">
        <div>
          <h1>ترمینال مودم</h1>
          <span>با حساب سیستم مودم وارد شوید. نشست شل تا زمان خروج یا قطع اتصال باز می‌ماند.</span>
        </div>
        {endpoint ? (
          <div className="dw-terminal-actions">
            {open ? <a href={endpoint} target="_blank" rel="noopener noreferrer">باز کردن در تب جدا</a> : null}
            <Button variant={open ? "outline" : "default"} onClick={() => setOpen(!open)}>
              {open ? 'قطع نشست' : 'شروع نشست'}
            </Button>
          </div>
        ) : null}
      </header>
      {endpoint ? null : <p className="dw-pty-note">برای ورود به ترمینال، پنل را از طریق HTTPS باز کنید.</p>}
      {open && endpoint ? (
        <iframe className="dw-pty-frame" src={endpoint} title="نشست تعاملی مودم" referrerPolicy="no-referrer" />
      ) : null}
    </section>
  );
}
