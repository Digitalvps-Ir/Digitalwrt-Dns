'use client';

import * as React from 'react';
import { LazyLog } from '@melloware/react-logviewer';
import { Button } from '@/components/ui/button';

type Event = { timestamp: number; kind: string; upstream: number; reason: string };

export function EngineLog({ events, paused, busy, onPause, onRefresh, onClear }: {
  events: Event[]; paused: boolean; busy: boolean;
  onPause: () => void; onRefresh: () => void; onClear: () => void;
}): React.JSX.Element {
  const text = events.map(item => {
    const time = new Date(item.timestamp * 1000).toLocaleString('fa-IR-u-nu-latn', { hour12: false });
    const state = item.kind === 'upstream_failed' ? 'UPSTREAM FAILED' : 'UPSTREAM RECOVERED';
    return `${time}  ${state}  #${item.upstream}  ${item.reason}`;
  }).join('\n');
  return <section className="dw-console-shell dw-log-shell" aria-label="لاگ عملیاتی">
    <header className="dw-console-header">
      <div><p className="dw-console-eyebrow">DigitalWRT DNS / LIVE</p><h1>لاگ عملیاتی</h1></div>
      <span className={`dw-console-status ${paused ? 'is-paused' : 'is-live'}`} role="status"><i aria-hidden="true" />{paused ? 'متوقف' : 'در حال پایش'}</span>
    </header>
    <div className="dw-console-controls">
      <div className="dw-console-selects"><span className="dw-engine-log-source">رویدادهای هسته · حافظهٔ محدود</span></div>
      <div className="dw-console-actions">
        <Button onClick={onPause}>{paused ? 'ادامه' : 'توقف'}</Button>
        <Button onClick={onRefresh}>تازه‌سازی</Button>
        <Button variant="destructive" disabled={busy || events.length === 0} onClick={onClear}>پاک‌سازی</Button>
        <Button disabled={events.length === 0} onClick={() => { void navigator.clipboard.writeText(text); }}>کپی</Button>
      </div>
    </div>
    <div className="dw-log-output" dir="ltr">
      {events.length === 0 && <p className="dw-log-empty">هنوز رویدادی ثبت نشده است</p>}
      <LazyLog text={text} follow selectableLines enableSearch={events.length > 0} enableLineNumbers={events.length > 0}
        style={{ height: '100%', width: '100%', background: '#101722', color: '#e8eef8', fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: '13px' }} />
    </div>
  </section>;
}
