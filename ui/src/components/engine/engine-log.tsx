'use client';

import * as React from 'react';
import ArticleOutlined from '@mui/icons-material/ArticleOutlined';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { useEngineLanguage } from './workspace';

type Event = { timestamp: number; kind: string; upstream: number; reason: string };

export function EngineLog({ events, paused, busy, onPause, onRefresh, onClear }: {
  events: Event[]; paused: boolean; busy: boolean;
  onPause: () => void; onRefresh: () => void; onClear: () => void;
}): React.JSX.Element {
  const { label, locale } = useEngineLanguage();
  const [search, setSearch] = React.useState('');
  const [clipboardStatus, setClipboardStatus] = React.useState('');
  const clock = new Intl.DateTimeFormat(latinDigitLocale(locale), { dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' });
  const term = search.trim().toLowerCase();
  const visible = events.map((item, index) => {
    const failed = item.kind === 'upstream_failed';
    return { ...item, index, failed, time: clock.format(item.timestamp * 1000), kindLabel: failed ? 'UPSTREAM FAILED' : 'UPSTREAM RECOVERED' };
  }).filter(item => `${item.time} ${item.kindLabel} #${item.upstream} ${item.reason}`.toLowerCase().includes(term));

  async function copy() {
    try {
      await navigator.clipboard.writeText(visible.map(item => `${item.time}  ${item.kindLabel}  #${item.upstream}  ${item.reason}`).join('\n'));
      setClipboardStatus(label('رویدادها کپی شدند', 'Events copied'));
    } catch {
      setClipboardStatus(label('کپی انجام نشد', 'Clipboard is unavailable'));
    }
  }

  return <section className="dwd-console" aria-labelledby="dns-run-log-title">
    <header className="dwd-console-head">
      <h2 id="dns-run-log-title"><ArticleOutlined aria-hidden="true" />{label('رویدادهای هسته', 'Engine events')}</h2>
      <Badge tone={paused ? 'neutral' : 'success'}><i aria-hidden="true" />{paused ? label('متوقف', 'Paused') : label('به‌روزرسانی خودکار', 'Auto-refresh')}</Badge>
    </header>
    <div className="dwd-console-tools">
      <Input type="search" aria-label={label('جست‌وجوی رویداد', 'Search events')} placeholder={label('جست‌وجو در رویدادها', 'Search events')}
        value={search} onChange={event => setSearch(event.currentTarget.value)} />
      <Button aria-pressed={paused} onClick={onPause}>{paused ? label('ادامه', 'Resume') : label('توقف', 'Pause')}</Button>
      <Button onClick={onRefresh}>{label('تازه‌سازی', 'Refresh')}</Button>
      <Button variant="destructive" disabled={busy || events.length === 0} onClick={onClear}>{label('پاک‌سازی', 'Clear')}</Button>
      <Button disabled={visible.length === 0} onClick={() => void copy()}>{label('کپی', 'Copy')}</Button>
    </div>
    {clipboardStatus && <p role="status">{clipboardStatus}</p>}
    {visible.length > 0 ? <ol className="dwd-console-lines" dir="ltr" tabIndex={0} aria-label={label('رویدادهای هسته', 'Engine events')}>
      {visible.map(item => <li key={`${item.timestamp}:${item.index}`}>
        <time>{item.time}</time><strong data-failed={item.failed}>{item.kindLabel}</strong><span>#{item.upstream} {item.reason}</span>
      </li>)}
    </ol> : <p>{term ? label('رویدادی مطابق جست‌وجو نیست', 'No matching events') : label('هنوز رویدادی ثبت نشده است', 'No events recorded')}</p>}
  </section>;
}
