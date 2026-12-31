'use client';

import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { latinDigitLocale } from '@/lib/latin-digit-locale';

const metricsUrl = '/cgi-bin/luci/admin/services/digitalwrt-dns-api/metrics';
const sparklineLength = 48;

type RequestWindows = {
  sampled_seconds: number;
  last_second: number | null;
  last_minute: number;
  last_hour: number;
  last_day: number;
  recent_seconds: number[];
};

export function RequestTraffic(): React.JSX.Element {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'fa-IR';
  const persian = locale.startsWith('fa');
  const label = (fa: string, en: string) => persian ? fa : en;
  const number = new Intl.NumberFormat(latinDigitLocale(locale));
  const [traffic, setTraffic] = React.useState<RequestWindows>();
  const [stale, setStale] = React.useState(false);

  React.useEffect(() => {
    let active: AbortController | undefined;
    let limit: ReturnType<typeof setTimeout>;
    let stopped = false;

    async function poll() {
      if (document.hidden || active) return;
      const controller = new AbortController();
      active = controller;
      limit = setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(metricsUrl, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json() as { request_windows?: RequestWindows };
        const windows = data.request_windows;
        if (!stopped) {
          setTraffic(windows?.sampled_seconds ? windows : undefined);
          setStale(false);
        }
      } catch {
        if (!stopped) setStale(true);
      } finally {
        clearTimeout(limit);
        active = undefined;
      }
    }

    void poll();
    const timer = setInterval(() => void poll(), 1000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      stopped = true;
      active?.abort();
      clearTimeout(limit);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, []);

  const available = label('از آخرین راه‌اندازی هسته', 'Since engine start');
  const recent = traffic?.recent_seconds.slice(-sparklineLength) ?? [];
  const maximum = Math.max(1, ...recent);
  const x = (index: number) => (sparklineLength - recent.length + index) * 100 / (sparklineLength - 1);
  const points = recent.map((value, index) => `${x(index).toFixed(2)},${(25 - value * 22 / maximum).toFixed(2)}`).join(' ');
  const ranges = [
    { text: label('1 دقیقهٔ اخیر', 'Last minute'), seconds: 60, count: traffic?.last_minute },
    { text: label('1 ساعت اخیر', 'Last hour'), seconds: 3600, count: traffic?.last_hour },
    { text: label('24 ساعت اخیر', 'Last 24 hours'), seconds: 86400, count: traffic?.last_day },
  ];

  return <div className="dw-request-traffic" dir={persian ? 'rtl' : 'ltr'}>
    <dt>{label('درخواست در ثانیه', 'Requests per second')}</dt>
    <dd>
      <span className="dw-request-now" data-request-count="1" dir="ltr">
        {traffic?.last_second == null ? '—' : number.format(traffic.last_second)}
      </span>
      {recent.length > 1 && <svg className="dw-request-sparkline" viewBox="0 0 100 27" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 25 H100" stroke="currentColor" strokeOpacity=".22" fill="none" />
        <polygon points={`${x(0)},25 ${points} 100,25`} fill="currentColor" fillOpacity=".13" />
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>}
      <dl className="dw-request-ranges">
        {ranges.map(range => <div key={range.seconds}>
          <dt>{range.text}</dt>
          <dd dir="ltr" data-request-count={range.seconds}>{range.count === undefined ? '—' : number.format(range.count)}</dd>
        </div>)}
      </dl>
      <span className="dw-request-coverage">{stale ? label('به‌روزرسانی موقتاً قطع است', 'Refresh temporarily unavailable')
        : traffic && traffic.sampled_seconds < 86400 ? available : ''}</span>
    </dd>
  </div>;
}
