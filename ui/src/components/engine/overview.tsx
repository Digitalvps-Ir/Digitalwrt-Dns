'use client';

import * as React from 'react';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import PublicOutlined from '@mui/icons-material/PublicOutlined';
import OfflineBoltOutlined from '@mui/icons-material/OfflineBoltOutlined';
import StorageOutlined from '@mui/icons-material/StorageOutlined';
import ShieldOutlined from '@mui/icons-material/ShieldOutlined';
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined';
import DevicesOutlined from '@mui/icons-material/DevicesOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import BarChartOutlined from '@mui/icons-material/BarChartOutlined';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { type Leader } from './engine-observability';
import { RequestTraffic } from './request-traffic';
import { useEngineLanguage } from './workspace';

export type Status = { version: string; uptime_seconds: number; queries: number; cache_hits: number; failures: number; cache_entries: number };
export type Metrics = { queries: number; completed: number; cache_hits: number; blocked: number; failures: number; average_duration_us: number; cache_hit_rate_basis_points: number };
export type Bucket = { period: string; queries: number };

function LoadHistory({ hourly, daily }: { hourly: Bucket[]; daily: Bucket[] }) {
  const { label, locale, rtl } = useEngineLanguage();
  const [range, setRange] = React.useState<'hour' | 'day'>('hour');
  const items = (range === 'hour' ? hourly : daily).slice(-24);
  const number = new Intl.NumberFormat(latinDigitLocale(locale), { notation: 'compact' });
  const calendar = new Intl.DateTimeFormat(latinDigitLocale(locale), range === 'hour'
    ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    : { month: 'short', day: 'numeric' });
  const formatDate = (period: string) => {
    const value = Number(period) * (range === 'hour' ? 3_600_000 : 86_400_000);
    return Number.isFinite(value) ? calendar.format(value) : period;
  };
  const max = Math.max(1, ...items.map(item => item.queries));
  const chartTitle = label('روند درخواست‌ها', 'Request history');

  return <Card className="dw-engine-panel dwd-history">
    <CardHeader className="dwd-card-heading">
      <h2><BarChartOutlined aria-hidden="true" />{chartTitle}</h2>
      <div className="dwd-segment" aria-label={label('بازهٔ نمودار', 'Chart range')} role="group">
        <button type="button" aria-pressed={range === 'hour'} onClick={() => setRange('hour')}>{label('ساعتی', 'Hourly')}</button>
        <button type="button" aria-pressed={range === 'day'} onClick={() => setRange('day')}>{label('روزانه', 'Daily')}</button>
      </div>
    </CardHeader>
    <CardContent>
      {items.length > 0 ? <div className="dwd-chart" dir="ltr">
        <div className="dwd-chart-scale" aria-hidden="true"><span>{number.format(max)}</span><span>{number.format(max / 2)}</span><span>0</span></div>
        <div className="dwd-chart-plot">
          <div className="dwd-chart-columns" role="group" aria-label={chartTitle}>
            {items.map(item => {
              const summary = label(`${formatDate(item.period)}، ${item.queries} درخواست`, `${formatDate(item.period)}, ${item.queries} requests`);
              return <span key={item.period} role="img" aria-label={summary} title={summary}><i style={{ height: `${Math.max(1, item.queries * 100 / max)}%` }} /></span>;
            })}
          </div>
          <div className="dwd-chart-axis" aria-hidden="true"><bdi>{formatDate(items[0].period)}</bdi><bdi>{formatDate(items.at(-1)!.period)}</bdi></div>
        </div>
      </div> : <p className="dwd-history-empty" dir={rtl ? 'rtl' : 'ltr'}>{label('هنوز داده‌ای برای این بازه ثبت نشده است', 'No requests recorded for this range')}</p>}
    </CardContent>
  </Card>;
}

function Rankings({ items, type }: { items: Leader[]; type: 'domain' | 'client' }) {
  const { label, locale } = useEngineLanguage();
  const visible = items.slice(0, 5);
  const highest = Math.max(1, ...visible.map(item => item.queries));
  const format = new Intl.NumberFormat(latinDigitLocale(locale));
  const Icon = type === 'domain' ? PublicOutlined : DevicesOutlined;
  const title = type === 'domain' ? label('دامنه‌های پرتکرار', 'Top domains') : label('دستگاه‌های پرترافیک', 'Top clients');
  return <Card className="dw-engine-panel dwd-ranking-card">
    <CardHeader className="dwd-card-heading"><h2><Icon aria-hidden="true" />{title}</h2></CardHeader>
    <CardContent>
      {visible.length > 0 ? <ol className="dwd-ranking-list">{visible.map(item => {
        const name = item[type] || '—';
        return <li key={name}>
          <div><bdi dir="ltr" title={name}>{name}</bdi><strong dir="ltr">{format.format(item.queries)}</strong></div>
          <span aria-hidden="true"><i style={{ width: `${item.queries * 100 / highest}%` }} /></span>
        </li>;
      })}</ol> : <p className="dw-data-empty">{label('داده‌ای ثبت نشده است', 'No data recorded')}</p>}
    </CardContent>
  </Card>;
}

export function Overview({ status, metrics, offline, domains, clients, hourly, daily, exportPath, children }: {
  status?: Status; metrics?: Metrics; offline: boolean; domains: Leader[]; clients: Leader[];
  hourly: Bucket[]; daily: Bucket[]; exportPath: string; children: React.ReactNode;
}) {
  const { label, locale } = useEngineLanguage();
  const format = new Intl.NumberFormat(latinDigitLocale(locale), { maximumFractionDigits: 1 });
  const num = (value: number | undefined) => value === undefined ? '—' : format.format(value);
  const cards = [
    { title: label('کل درخواست‌ها', 'Total requests'), icon: PublicOutlined, value: num(status?.queries) },
    { title: label('پاسخ از کش', 'Cache hit rate'), icon: OfflineBoltOutlined, value: num(metrics && metrics.cache_hit_rate_basis_points / 100), unit: metrics ? '%' : '' },
    { title: label('میانگین زمان پاسخ', 'Average response'), icon: ScheduleOutlined, value: num(metrics && metrics.average_duration_us / 1000), unit: metrics ? 'ms' : '' },
    { title: label('مسدودشده', 'Blocked'), icon: ShieldOutlined, value: num(metrics?.blocked) },
    { title: label('ورودی‌های کش', 'Cache entries'), icon: StorageOutlined, value: num(status?.cache_entries) },
  ];
  return <div className="dwd-overview">
    <section className="dwd-hero" aria-labelledby="dns-overview-title">
      <div className="dwd-hero-content">
        <Badge tone={offline ? 'warning' : status ? 'success' : 'neutral'}>
          <i aria-hidden="true" />{offline ? label('ارتباط با هسته قطع است', 'Engine unreachable') : status ? label('هسته فعال است', 'Engine online') : label('در انتظار هسته', 'Waiting for engine')}
        </Badge>
        <h1 id="dns-overview-title">{label('نمای کلی DNS', 'DNS overview')}</h1>
        {status && <p className="dwd-hero-meta"><bdi dir="ltr">DigitalWRT DNS {status.version}</bdi><span>{label('خطا از زمان راه‌اندازی', 'Errors since startup')} <strong>{num(status.failures)}</strong></span></p>}
        <div className="dwd-hero-actions">
          <a className="dwd-hero-primary" href="#dns-management"><SettingsOutlined aria-hidden="true" />{label('مدیریت DNS', 'Manage DNS')}</a>
          <a href={exportPath} download><DownloadOutlined aria-hidden="true" />{label('خروجی Prometheus', 'Export Prometheus')}</a>
        </div>
      </div>
      <div className="dwd-hero-art" aria-hidden="true">
        <div className="dwd-hero-platform"><span /><span /><span /><span /><span /></div>
        <div className="dwd-hero-isotope"><div /><div /><div className="dwd-hero-chip"><DnsOutlined /></div></div>
        <i className="dwd-art-node dwd-art-node-a" /><i className="dwd-art-node dwd-art-node-b" /><i className="dwd-art-node dwd-art-node-c" />
      </div>
    </section>
    <dl className="dwd-metrics">{cards.map(card => {
      const Icon = card.icon;
      return <div key={card.title}><dt><Icon aria-hidden="true" />{card.title}</dt><dd dir="ltr">{card.value}{card.unit && <small>{card.unit}</small>}</dd></div>;
    })}</dl>
    <div className="dwd-traffic-grid">
      <LoadHistory hourly={hourly} daily={daily} />
      <dl className="dw-engine-panel dwd-traffic"><RequestTraffic /></dl>
    </div>
    <div className="dwd-rankings">
      <Rankings type="domain" items={domains} />
      <Rankings type="client" items={clients} />
    </div>
    {children}
  </div>;
}
