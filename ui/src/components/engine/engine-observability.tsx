'use client';

import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { Table } from '@/components/ui/table';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { downloadText } from '@/lib/local-download';

export type Query = { timestamp: number; client: string; domain: string; qtype: number | string; rcode: number; duration_us: number };
export type Leader = { domain?: string; client?: string; queries: number; error: number };
export type Upstream = { transport: string; address: string; group?: string; attempts: number; successes: number; failures: number; last_error: string; cooldown_ms: number };

const queryNames: Record<string, string> = { '1': 'A', '2': 'NS', '5': 'CNAME', '6': 'SOA', '12': 'PTR', '15': 'MX', '16': 'TXT', '28': 'AAAA', '33': 'SRV', '64': 'SVCB', '65': 'HTTPS' };
const responseNames: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
const reasonLabels: Record<string, string> = {
  timeout: 'مهلت پاسخ تمام شد',
  connection_closed: 'اتصال پیش از دریافت پاسخ بسته شد',
  refused: 'اتصال از مقصد رد شد',
  invalid_response: 'پاسخ دریافتی معتبر نبود',
  network: 'ارتباط شبکه برقرار نشد',
  servfail: 'بالادستی SERVFAIL برگرداند',
};

function useLabels() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'fa-IR';
  const persian = locale.startsWith('fa');
  return {
    persian,
    t: (fa: string, en: string) => persian ? fa : en,
    number: new Intl.NumberFormat(latinDigitLocale(locale)),
    clock: new Intl.DateTimeFormat(latinDigitLocale(locale), { dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }),
  };
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="dw-data-empty" role="status">{children}</p>;
}

function queryType(item: Query) {
  return queryNames[String(item.qtype)] ?? String(item.qtype);
}

export function QueryExplorer({ rows, onRefresh }: { rows: Query[] | undefined; onRefresh: () => void }) {
  const { t, number, clock, persian } = useLabels();
  const [search, setSearch] = React.useState('');
  const [type, setType] = React.useState('');
  const [result, setResult] = React.useState('');
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const items = rows ?? [];
  const types = [...new Set(items.map(item => queryType(item)))].toSorted();
  const term = search.trim().toLowerCase();
  const filtered = items.filter(item =>
    (!type || queryType(item) === type) &&
    (!result || (result === 'ok' ? item.rcode === 0 : item.rcode !== 0)) &&
    `${item.domain} ${item.client} ${queryType(item)}`.toLowerCase().includes(term));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, (current + 1) * pageSize);
  const headings = [
    t('دامنه', 'Domain'), t('نوع', 'Type'), t('کلاینت', 'Client'), t('زمان', 'Time'), t('زمان پاسخ', 'Response'), t('نتیجه', 'Result'),
  ];
  return <Card className="dw-engine-panel dw-data-panel" dir={persian ? 'rtl' : 'ltr'}>
    <CardHeader className="dw-engine-panel-head">
      <h2>{t('تاریخچهٔ DNS', 'DNS history')}</h2>
      <span>{number.format(filtered.length)} / {number.format(items.length)}</span>
    </CardHeader>
    <CardContent>
      <div className="dw-data-controls">
        <Input type="search" aria-label={t('جست‌وجوی درخواست', 'Search queries')} placeholder={t('دامنه یا IP کلاینت', 'Domain or client IP')}
          value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} />
        <NativeSelect aria-label={t('نوع درخواست', 'Query type')} value={type} onChange={event => { setType(event.target.value); setPage(0); }}>
          <option value="">{t('همهٔ نوع‌ها', 'All types')}</option>
          {type && !types.includes(type) && <option value={type}>{type}</option>}
          {types.map(value => <option key={value} value={value}>{value}</option>)}
        </NativeSelect>
        <NativeSelect aria-label={t('نتیجهٔ درخواست', 'Query result')} value={result} onChange={event => { setResult(event.target.value); setPage(0); }}>
          <option value="">{t('همهٔ نتایج', 'All results')}</option><option value="ok">NOERROR</option><option value="other">{t('سایر پاسخ‌ها', 'Other responses')}</option>
        </NativeSelect>
        <Button onClick={onRefresh}>{t('تازه‌سازی', 'Refresh')}</Button>
        <Button disabled={filtered.length === 0} onClick={() => downloadText('digitalwrt-queries.json', JSON.stringify(filtered, null, 2), 'application/json')}>
          {t('خروجی JSON', 'Export JSON')}
        </Button>
      </div>
      {visible.length > 0 ? <Table aria-label={t('درخواست‌های اخیر', 'Recent queries')}>
        <thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{visible.map((item, index) => {
          const values = [item.domain, queryType(item), item.client, clock.format(item.timestamp * 1000),
            `${number.format(item.duration_us / 1000)} ms`, responseNames[item.rcode] ?? `RCODE ${item.rcode}`];
          return <tr key={`${item.timestamp}-${item.domain}-${item.client}-${index}`}>
            {values.map((value, column) => <td data-label={headings[column]} key={headings[column]}>
              {column === 5 ? <Badge dir="ltr" tone={item.rcode === 0 ? 'success' : item.rcode === 2 ? 'danger' : 'neutral'}>{value}</Badge>
                : <bdi dir="ltr" title={column === 0 ? value : undefined}>{value}</bdi>}
            </td>)}
          </tr>;
        })}</tbody>
      </Table> : <Empty>{rows === undefined ? t('در انتظار گزارش هسته', 'Waiting for query data')
        : items.length === 0 ? t('هنوز در حافظهٔ هسته درخواستی ثبت نشده است', 'No requests are recorded in the engine history')
          : t('درخواستی مطابق فیلترها نیست', 'No matching queries')}</Empty>}
      <div className="dw-data-pagination">
        <span>{number.format(filtered.length === 0 ? 0 : current * pageSize + 1)}–{number.format(Math.min(filtered.length, (current + 1) * pageSize))} / {number.format(filtered.length)}</span>
        <div>
          <NativeSelect aria-label={t('ردیف در صفحه', 'Rows per page')} value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(0); }}>
            <option value="10">10</option><option value="20">20</option><option value="50">50</option>
          </NativeSelect>
          <Button disabled={current === 0} onClick={() => setPage(current - 1)}>{t('قبلی', 'Previous')}</Button>
          <Button disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{t('بعدی', 'Next')}</Button>
        </div>
      </div>
    </CardContent>
  </Card>;
}

export function ClientExplorer({ rows }: { rows: Leader[] | undefined }) {
  const { t, number, persian } = useLabels();
  const [search, setSearch] = React.useState('');
  const visible = (rows ?? []).filter(item => item.client?.toLowerCase().includes(search.trim().toLowerCase()));
  const headings = [t('نشانی کلاینت', 'Client IP'), t('درخواست‌ها', 'Requests'), t('خطای برآورد', 'Estimate error')];
  return <Card className="dw-engine-panel dw-data-panel" dir={persian ? 'rtl' : 'ltr'}>
    <CardHeader className="dw-engine-panel-head"><h2>{t('کلاینت‌های مشاهده‌شده', 'Observed clients')}</h2><span>{number.format(visible.length)}</span></CardHeader>
    <CardContent>
      <div className="dw-data-controls"><Input type="search" aria-label={t('جست‌وجوی کلاینت', 'Search clients')} value={search}
        onChange={event => setSearch(event.target.value)} placeholder={t('نشانی IP کلاینت', 'Client IP address')} /></div>
      {visible.length > 0 ? <Table aria-label={t('کلاینت‌های پرتکرار', 'Top clients')}>
        <thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
        <tbody>{visible.map(item => <tr key={item.client}>
          <td data-label={headings[0]}><bdi dir="ltr">{item.client}</bdi></td>
          <td data-label={headings[1]}>{number.format(item.queries)}</td>
          <td data-label={headings[2]}>{number.format(item.error)}</td>
        </tr>)}</tbody>
      </Table> : <Empty>{t('کلاینتی برای نمایش وجود ندارد', 'No clients to show')}</Empty>}
      {(rows ?? []).some(item => item.client === '127.0.0.1' || item.client === '::1') &&
        <p className="dw-engine-context">{t('درخواست‌هایی که از dnsmasq می‌آیند با نشانی خود مودم دیده می‌شوند', 'Queries forwarded by dnsmasq appear under the router’s address')}</p>}
    </CardContent>
  </Card>;
}

export function UpstreamOverview({ rows, onRefresh }: { rows: Upstream[] | undefined; onRefresh: () => void }) {
  const { t, number, persian } = useLabels();
  const [group, setGroup] = React.useState('');
  const items = rows ?? [];
  const groups = [...new Set(items.map(item => item.group || 'default'))].toSorted();
  const visible = items.filter(item => !group || (item.group || 'default') === group);
  return <Card className="dw-engine-panel dw-data-panel" dir={persian ? 'rtl' : 'ltr'}>
    <CardHeader className="dw-engine-panel-head"><h2>{t('وضعیت سرورها', 'Resolver health')}</h2><span>{number.format(visible.length)}</span></CardHeader>
    <CardContent>
      <div className="dw-data-controls">
        <NativeSelect aria-label={t('گروه سرور', 'Server group')} value={group} onChange={event => setGroup(event.target.value)}>
          <option value="">{t('همهٔ گروه‌ها', 'All groups')}</option>
          {group && !groups.includes(group) && <option value={group}>{group}</option>}
          {groups.map(name => <option key={name} value={name}>{name}</option>)}
        </NativeSelect>
        <Button onClick={onRefresh}>{t('تازه‌سازی', 'Refresh')}</Button>
      </div>
      {visible.length > 0 ? <div className="dw-engine-grid">{visible.map((item, index) => {
        const failed = item.last_error && item.last_error !== 'none';
        const health = item.attempts === 0 ? 'unknown' : failed ? 'error' : 'healthy';
        return <article className="dw-engine-upstream dw-upstream-observed" key={`${item.transport}:${item.address}:${item.group}:${index}`}>
          <div><bdi dir="ltr">{item.address}</bdi><Badge tone={health === 'healthy' ? 'success' : health === 'error' ? 'danger' : 'neutral'}>{health === 'unknown'
            ? t('آزمایش‌نشده', 'Untested') : health === 'error' ? t('دارای خطا', 'Degraded') : t('پاسخ‌گو', 'Healthy')}</Badge></div>
          <small><bdi>{item.transport} · {item.group || 'default'}</bdi></small>
          <dl><div><dt>{t('موفق', 'Successful')}</dt><dd>{number.format(item.successes)}</dd></div>
            <div><dt>{t('ناموفق', 'Failed')}</dt><dd>{number.format(item.failures)}</dd></div></dl>
          {failed && <small>{persian ? reasonLabels[item.last_error] || item.last_error : item.last_error}
            {item.cooldown_ms > 0 && ` · ${number.format(Math.ceil(item.cooldown_ms / 1000))} ${t('ثانیه تا تلاش بعدی', 'seconds until retry')}`}</small>}
        </article>;
      })}</div> : <Empty>{t('سروری برای نمایش وجود ندارد', 'No upstream servers to show')}</Empty>}
    </CardContent>
  </Card>;
}
