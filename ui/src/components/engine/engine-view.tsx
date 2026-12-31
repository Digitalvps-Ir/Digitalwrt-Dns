'use client';

import * as React from 'react';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { EngineLog } from './engine-log';
import { EngineSettings } from './engine-settings';
import { EngineTerminal } from './engine-terminal';

const apiBase = '/cgi-bin/luci/admin/services/digitalwrt-dns-api/';
const number = new Intl.NumberFormat(latinDigitLocale('fa-IR'));

type Tab = 'dashboard' | 'query-log' | 'upstream-servers' | 'clients' | 'log' | 'term' | 'settings';
type Status = { version: string; uptime_seconds: number; queries: number; cache_hits: number; failures: number; cache_entries: number };
type Metrics = { queries: number; completed: number; cache_hits: number; blocked: number; failures: number; average_duration_us: number; cache_hit_rate_basis_points: number };
type Upstream = { transport: string; address: string; group?: string; attempts: number; successes: number; failures: number; last_error: string; cooldown_ms: number };
type Query = { timestamp: number; client: string; domain: string; qtype: number | string; rcode: number; duration_us: number };
type Leader = { domain?: string; client?: string; queries: number; error: number };
type Bucket = { period: string; queries: number };
type Event = { timestamp: number; kind: string; upstream: number; reason: string };
type AuditEntry = { timestamp: number; client: string; group: string; domain: string | null; qtype: number | null; rcode: number; duration_us: number };
type Audit = { enabled: boolean; entries: AuditEntry[]; errors?: number; dropped?: number; read_error?: boolean; firewall?: {rules: number; errors: number; dropped: number} };
type Snapshot = {
  status?: Status; metrics?: Metrics; upstreams?: Upstream[]; queries?: Query[];
  domains?: Leader[]; clients?: Leader[]; hourly?: Bucket[]; daily?: Bucket[]; events?: Event[];
  audit?: Audit;
};

async function read<T>(kind: string): Promise<T> {
  const response = await fetch(apiBase + kind, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

const upstreamErrors: Record<string, string> = {
  timeout: 'مهلت پاسخ تمام شد',
  connection_closed: 'اتصال پیش از دریافت پاسخ بسته شد',
  refused: 'اتصال از مقصد رد شد',
  invalid_response: 'پاسخ دریافتی معتبر نبود',
  network: 'ارتباط شبکه برقرار نشد',
  servfail: 'بالادستی SERVFAIL برگرداند',
};

const dnsCheckErrors: Record<string, string> = {
  engine_offline: 'رابط کنترل هسته پاسخ نداد',
  restart_failed: 'راه‌اندازی هسته ناموفق بود',
  engine_dns_failed: 'هسته روی پورت 6053 پاسخ DNS معتبر نداد',
  client_dns_failed: 'مسیر dnsmasq روی پورت 53 پاسخ DNS معتبر نداد',
};

async function post(kind: string, token: string, fields: Record<string, string> = {}): Promise<Record<string, unknown>> {
  if (!token) throw new Error('نشست LuCI برای اعمال تغییر آماده نیست');
  const response = await fetch(apiBase + kind, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ token, ...fields }).toString(),
  });
  const result = await response.json() as Record<string, unknown>;
  if (!response.ok) {
    const detail = typeof result.detail === 'string' ? result.detail : '';
    if (result.error === 'config_validation_failed') {
      const cause = detail.includes('secure upstream must be') ? 'DoT و DoH به نشانی bootstrap نیاز دارند: host/path=IP:port'
        : detail.includes('proxy requires TCP/DoT/DoH only') ? 'پروکسی با سرور UDP قابل ترکیب نیست؛ سرور TCP، DoT یا DoH انتخاب کنید'
          : detail || 'پیکربندی معتبر نیست؛ قالب و مقادیر سرورها را بررسی کنید';
      throw new Error(cause);
    }
    if (result.error === 'config_changed') {
      throw new Error('تنظیمات روی مودم تغییر کرده است. پیش‌نویس را کپی کنید و صفحه را دوباره باز کنید');
    }
    if (result.error === 'dns_apply_rolled_back') {
      throw new Error((dnsCheckErrors[detail] || 'آزمون DNS ناموفق بود') + '؛ تنظیمات قبلی بازگردانده شد');
    }
    if (result.error === 'rollback_failed') {
      throw new Error('وضعیت DNS پس از بازگشت تأیید نشد؛ لاگ سرویس را بررسی کنید');
    }
    throw new Error(String(result.error || `HTTP ${response.status}`));
  }
  return result;
}

function clock(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString('fa-IR-u-nu-latn', { hour12: false });
}

function bucketLabel(period: string, unit: 'hour' | 'day'): string {
  const timestamp = Number(period) * (unit === 'hour' ? 3_600_000 : 86_400_000);
  if (!Number.isFinite(timestamp)) return period;
  return new Date(timestamp).toLocaleString('fa-IR-u-nu-latn', unit === 'hour'
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
    : { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function queryType(value: number | string): string {
  const names: Record<string, string> = { '1': 'A', '2': 'NS', '5': 'CNAME', '6': 'SOA', '12': 'PTR', '15': 'MX', '16': 'TXT', '28': 'AAAA', '33': 'SRV', '64': 'SVCB', '65': 'HTTPS' };
  return names[String(value)] || String(value);
}

function Sparkline({ values }: { values: number[] }): React.JSX.Element {
  const maximum = Math.max(1, ...values);
  const points = values.map((value, index) => `${(index / 47 * 100).toFixed(2)},${(31 - value / maximum * 28).toFixed(2)}`).join(' ');
  return <svg className="dw-live-chart" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32 H100" className="dw-live-chart-baseline" /><polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.7" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function AuditPanel({ audit }: { audit?: Audit }): React.JSX.Element {
  const [visible, setVisible] = React.useState(false);
  return <section className="dw-engine-panel">
    <div className="dw-engine-panel-head"><h2>ممیزی DNS</h2><span>{audit?.enabled ? 'فعال' : 'غیرفعال'}</span></div>
    {audit?.enabled ? null : <p className="dw-engine-context">برای ثبت پایدار، مسیر فایل ممیزی را در تنظیمات گزارش و آمار مشخص کنید.</p>}
    {audit?.read_error ? <p role="status">خواندن فایل ممیزی ممکن نشد.</p> : null}
    {(audit?.dropped || audit?.errors) ? <p role="status">{number.format(audit.dropped || 0)} رکورد حذف‌شده از صف · {number.format(audit.errors || 0)} خطای نوشتن</p> : null}
    {audit?.firewall ? <p className="dw-engine-context">مجموعه‌های فایروال · {number.format(audit.firewall.rules)} قاعده · {number.format(audit.firewall.errors)} خطا · {number.format(audit.firewall.dropped)} از دست رفته</p> : null}
    {audit?.enabled ? <div className="dw-engine-toolbar">
      <button type="button" aria-expanded={visible} onClick={() => setVisible(!visible)}>{visible ? 'پنهان‌کردن رکوردها' : 'نمایش 20 رکورد آخر'}</button>
    </div> : null}
    {visible ? <div className="dw-engine-table-scroll"><table>
      <thead><tr><th>زمان</th><th>کلاینت</th><th>گروه</th><th>دامنه</th><th>کد پاسخ</th></tr></thead>
      <tbody>{(audit?.entries ?? []).slice(0, 20).map((entry, index) => <tr key={`${entry.timestamp}-${index}`}>
        <td data-label="زمان">{clock(entry.timestamp)}</td><td data-label="کلاینت" dir="ltr">{entry.client}</td>
        <td data-label="گروه" dir="ltr">{entry.group}</td><td data-label="دامنه" dir="ltr">{entry.domain ?? '—'}</td>
        <td data-label="کد پاسخ">{number.format(entry.rcode)}</td>
      </tr>)}</tbody>
    </table></div> : null}
  </section>;
}

export function EngineView({ tab }: { tab: Tab }): React.JSX.Element {
  const [snapshot, setSnapshot] = React.useState<Snapshot>({});
  const [error, setError] = React.useState('');
  const [filter, setFilter] = React.useState('');
  const [queryPage, setQueryPage] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [token, setToken] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [config, setConfig] = React.useState<string>();
  const [configError, setConfigError] = React.useState(false);
  const hasEditor = tab === 'dashboard' || tab === 'settings';
  const [baseConfig, setBaseConfig] = React.useState<string>();
  const [qps, setQps] = React.useState(0);
  const [samples, setSamples] = React.useState<number[]>(() => Array(48).fill(0) as number[]);
  const lastQueryRef = React.useRef<{ count: number; time: number } | null>(null);

  React.useEffect(() => {
    function onMessage(event: MessageEvent): void {
      if (event.origin === window.location.origin && event.source === window.parent &&
          event.data?.kind === 'digitalwrt-token' && typeof event.data.token === 'string') {
        setToken(event.data.token);
      }
    }
    window.addEventListener('message', onMessage);
    if (window.parent !== window) window.parent.postMessage({ kind: 'digitalwrt-ready' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const loadConfig = React.useCallback(async (): Promise<void> => {
    setConfigError(false);
    try {
      const data = await read<{ config: string }>('config');
      setConfig(data.config);
      setBaseConfig(data.config);
    } catch {
      setConfigError(true);
    }
  }, []);

  React.useEffect(() => {
    if (hasEditor) void loadConfig();
  }, [hasEditor, loadConfig]);

  const refresh = React.useCallback(async (): Promise<void> => {
    const kinds = tab === 'dashboard' ? ['status', 'metrics', 'domains', 'clients', 'hourly', 'daily']
      : tab === 'query-log' ? ['queries']
      : tab === 'upstream-servers' ? ['upstreams']
      : tab === 'clients' ? ['clients']
      : tab === 'log' ? ['log', 'audit']
      : tab === 'settings' ? ['status'] : [];
    if (kinds.length === 0) return;
    const results = await Promise.allSettled(kinds.map(kind => read<Record<string, unknown>>(kind)));
    const next: Snapshot = {};
    for (const [index, result] of results.entries()) {
      if (result.status !== 'fulfilled') continue;
      const data = result.value;
      switch (kinds[index]) {
        case 'status': {
          next.status = data as Status;
          if (tab === 'dashboard') {
            const count = Number(data.queries || 0);
            const time = Date.now();
            const previous = lastQueryRef.current;
            if (previous && time > previous.time && count >= previous.count) {
              const rate = (count - previous.count) * 1000 / (time - previous.time);
              setQps(rate);
              setSamples(values => [...values.slice(1), rate]);
            }
            lastQueryRef.current = { count, time };
          }
          break;
        }
        case 'metrics': { next.metrics = data as Metrics; break; }
        case 'domains': { next.domains = (data.domains || []) as Leader[]; break; }
        case 'clients': { next.clients = (data.clients || []) as Leader[]; break; }
        case 'hourly': { next.hourly = (data.hourly || []) as Bucket[]; break; }
        case 'daily': { next.daily = (data.daily || []) as Bucket[]; break; }
        case 'upstreams': { next.upstreams = (data.upstreams || []) as Upstream[]; break; }
        case 'queries': { next.queries = (data.queries || []) as Query[]; break; }
        case 'log': { next.events = (data.events || []) as Event[]; break; }
        case 'audit': { next.audit = data as Audit; break; }
      }
    }
    setSnapshot(previous => ({ ...previous, ...next }));
    setError(results.every(result => result.status === 'rejected') ? 'دریافت داده از هسته ممکن نشد' : '');
  }, [tab]);

  React.useEffect(() => {
    void refresh();
    if (tab === 'settings' || tab === 'term') return;
    const timer = window.setInterval(() => {
      if (!paused && !document.hidden) void refresh();
    }, tab === 'dashboard' ? 30000 : 10000);
    return () => window.clearInterval(timer);
  }, [refresh, paused, tab]);

  const operate = async (kind: string, fields: Record<string, string> = {}): Promise<void> => {
    setBusy(true); setMessage('در حال اجرا…');
    try {
      const result = await post(kind, token, fields);
      if (kind === 'config-save') {
        setMessage(result.unchanged ? 'پیکربندی از قبل همین مقدار را دارد' : 'ذخیره شد و پاسخ DNS هسته و مسیر کلاینت تأیید شد');
      } else {
        setMessage('عملیات انجام شد');
      }
      if (kind === 'config-save') setBaseConfig(fields.config);
      await refresh();
    } catch (error_) {
      setMessage(error_ instanceof Error ? error_.message : 'عملیات ناموفق بود');
    } finally { setBusy(false); }
  };

  const checkDns = async (): Promise<void> => {
    setBusy(true);
    setMessage('در حال آزمون DNS…');
    try {
      const response = await fetch(apiBase + 'dns-check', { credentials: 'same-origin', cache: 'no-store' });
      const result = await response.json() as { dns_verified?: boolean; error?: string };
      setMessage(response.ok && result.dns_verified
        ? 'هسته و dnsmasq هر دو پاسخ DNS معتبر دادند'
        : dnsCheckErrors[result.error || ''] || 'بررسی DNS ناموفق بود');
    } catch {
      setMessage('ارتباط با سرویس بررسی DNS برقرار نشد');
    } finally { setBusy(false); }
  };

  const metrics = snapshot.metrics;
  const status = snapshot.status;
  const filtered = (snapshot.queries || []).filter(item => `${item.domain} ${item.client} ${item.qtype}`.toLowerCase().includes(filter.toLowerCase()));
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(queryPage, pageCount - 1);
  const visibleQueries = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  const editor = config === undefined ? (
    <section id="dns-management" className="dw-engine-panel dw-settings-panel" aria-labelledby="dns-settings-title">
      <h2 id="dns-settings-title">مدیریت DNS</h2>
      {configError ? <div className="dw-engine-toolbar" role="alert">
        <span>خواندن تنظیمات ممکن نشد</span>
        <button type="button" onClick={() => void loadConfig()}>تلاش دوباره</button>
      </div> : <p role="status">در حال خواندن تنظیمات مودم…</p>}
    </section>
  ) : (
    <EngineSettings config={config} onChange={setConfig}
      onSave={() => void operate('config-save', { config, base_config: baseConfig ?? config })}
      onCheck={() => void checkDns()}
      onFlush={() => { if (window.confirm('کش DNS پاک شود؟')) void operate('cache-flush'); }}
      busy={busy} ready={!!token} dirty={config !== baseConfig} feedback={message} />
  );

  return <div className="dw-engine-shell" dir="rtl">
    {error ? <div className="dw-engine-notice" role="alert">{error}</div> : null}
    {message && !hasEditor ? <p className="dw-engine-notice" role="status">{message}</p> : null}
    {tab === 'dashboard' ? <div className="dw-dashboard">
      <section className="dw-overview" aria-labelledby="dns-overview-title">
        <div className="dw-overview-heading">
          <h1 id="dns-overview-title">داشبورد DNS</h1>
          <span className="dw-overview-status" data-online={!!status} role="status">
            {status ? 'فعال' : 'در انتظار پاسخ هسته'}
          </span>
        </div>
        <dl className="dw-overview-metrics">
          <div data-tone="green"><dt>کل درخواست‌ها</dt><dd>{status ? number.format(status.queries) : '—'}</dd></div>
          <div data-tone="amber"><dt>درخواست مسدود</dt><dd>{metrics ? number.format(metrics.blocked) : '—'}</dd></div>
          <div data-tone="blue"><dt>درخواست در ثانیه</dt><dd>{status ? qps.toFixed(1) : '—'}</dd><Sparkline values={samples} /></div>
          <div data-tone="violet"><dt>نرخ پاسخ از کش</dt><dd>{metrics ? ((metrics.cache_hit_rate_basis_points || 0) / 100).toFixed(1) + '%' : '—'}</dd></div>
          <div data-tone="teal"><dt>ورودی‌های کش</dt><dd>{status ? number.format(status.cache_entries) : '—'}</dd></div>
          <div data-tone="rose"><dt>میانگین زمان پاسخ</dt><dd>{metrics ? number.format(Math.round(metrics.average_duration_us / 1000)) : '—'} {metrics ? <small>ms</small> : null}</dd></div>
        </dl>
        {status ? <p className="dw-overview-note">خطا از آخرین راه‌اندازی <strong>{number.format(status.failures)}</strong></p> : null}
      </section>
      {editor}
      <div className="dw-engine-grid">
        <section className="dw-engine-panel"><h2>دامنه‌های پرتکرار</h2><ol className="dw-engine-leaders">{(snapshot.domains || []).slice(0, 10).map(item => <li key={item.domain}><bdi dir="ltr">{item.domain}</bdi><strong>{number.format(item.queries)}</strong></li>)}</ol></section>
        <section className="dw-engine-panel"><h2>کلاینت‌های پرتکرار</h2><ol className="dw-engine-leaders">{(snapshot.clients || []).slice(0, 10).map(item => <li key={item.client}><bdi dir="ltr">{item.client}</bdi><strong>{number.format(item.queries)}</strong></li>)}</ol></section>
        <section className="dw-engine-panel"><h2>24 ساعت اخیر</h2><div className="dw-engine-bars">{(snapshot.hourly || []).slice(-24).map(item => <span key={item.period} role="img" aria-label={`${bucketLabel(item.period, 'hour')}: ${number.format(item.queries)} درخواست`} title={`${bucketLabel(item.period, 'hour')}: ${number.format(item.queries)} درخواست`} style={{ height: `${Math.max(3, item.queries / Math.max(1, ...(snapshot.hourly || []).map(x => x.queries)) * 100)}%` }} />)}</div></section>
        <section className="dw-engine-panel"><h2>روزهای اخیر</h2><div className="dw-engine-bars">{(snapshot.daily || []).slice(-24).map(item => <span key={item.period} role="img" aria-label={`${bucketLabel(item.period, 'day')}: ${number.format(item.queries)} درخواست`} title={`${bucketLabel(item.period, 'day')}: ${number.format(item.queries)} درخواست`} style={{ height: `${Math.max(3, item.queries / Math.max(1, ...(snapshot.daily || []).map(x => x.queries)) * 100)}%` }} />)}</div></section>
      </div>
    </div> : null}
    {tab === 'query-log' ? <section className="dw-engine-panel"><div className="dw-engine-panel-head"><h1>گزارش درخواست‌ها</h1><span>{number.format(filtered.length)} ردیف از حافظهٔ محدود هسته</span></div><div className="dw-engine-toolbar"><input aria-label="جست‌وجوی درخواست" placeholder="دامنه، کلاینت یا نوع درخواست" value={filter} onChange={event => { setFilter(event.target.value); setQueryPage(0); }} /><button type="button" onClick={() => void refresh()}>تازه‌سازی</button></div><div className="dw-engine-table-scroll"><table><thead><tr><th>دامنه</th><th>نوع</th><th>کلاینت</th><th>زمان</th><th>پاسخ</th></tr></thead><tbody>{visibleQueries.map((item, index) => <tr key={`${item.timestamp}-${item.domain}-${item.client}-${currentPage * pageSize + index}`}><td data-label="دامنه" dir="ltr">{item.domain}</td><td data-label="نوع" dir="ltr">{queryType(item.qtype)}</td><td data-label="کلاینت" dir="ltr">{item.client}</td><td data-label="زمان" dir="ltr">{clock(item.timestamp)}</td><td data-label="پاسخ" dir="ltr">{number.format(Math.round(item.duration_us / 1000))} ms</td></tr>)}</tbody></table></div><div className="dw-engine-pagination"><span>{number.format(filtered.length > 0 ? currentPage * pageSize + 1 : 0)}–{number.format(Math.min(filtered.length, (currentPage + 1) * pageSize))} / {number.format(filtered.length)}</span><div><button type="button" disabled={currentPage === 0} onClick={() => setQueryPage(currentPage - 1)}>قبلی</button><button type="button" disabled={currentPage >= pageCount - 1} onClick={() => setQueryPage(currentPage + 1)}>بعدی</button></div></div></section> : null}
    {tab === 'upstream-servers' ? <section className="dw-engine-panel"><div className="dw-engine-panel-head"><h1>سرورهای بالادستی</h1><span>{number.format(snapshot.upstreams?.length || 0)} سرور</span></div><div className="dw-engine-grid">{(snapshot.upstreams || []).map((item, index) => <article className="dw-engine-upstream" key={`${item.transport}-${item.address}-${index}`}><div><bdi dir="ltr">{item.address}</bdi><span data-health={item.attempts === 0 ? 'unknown' : item.last_error && item.last_error !== 'none' ? 'error' : 'healthy'}>{item.attempts === 0 ? 'آزمایش‌نشده' : item.last_error && item.last_error !== 'none' ? 'دارای خطا' : 'پاسخ‌گو'}</span></div><small>{item.transport} · {item.group || 'default'} · موفق {number.format(item.successes)} · خطا {number.format(item.failures)}</small>{item.last_error && item.last_error !== 'none' ? <small>آخرین خطا · {upstreamErrors[item.last_error] || <bdi dir="ltr">{item.last_error}</bdi>}{item.cooldown_ms > 0 ? <> · تلاش دوباره بعد از {number.format(Math.ceil(item.cooldown_ms / 1000))} ثانیه</> : null}</small> : null}</article>)}</div></section> : null}
    {tab === 'clients' ? <section className="dw-engine-panel"><div className="dw-engine-panel-head"><h1>کلاینت‌ها</h1><span>شمار تقریبی درخواست‌ها</span></div>{(snapshot.clients || []).some(item => item.client === '127.0.0.1') ? <p className="dw-engine-context">درخواست‌های عبوری از dnsmasq با نشانی خود مودم دیده می‌شوند؛ نشانی دستگاه اصلی به این هسته منتقل نمی‌شود.</p> : null}<div className="dw-engine-table-scroll"><table><thead><tr><th>کلاینت</th><th>درخواست‌ها</th><th>خطای برآورد</th></tr></thead><tbody>{(snapshot.clients || []).map(item => <tr key={item.client}><td data-label="کلاینت" dir="ltr">{item.client}</td><td data-label="درخواست‌ها">{number.format(item.queries)}</td><td data-label="خطای برآورد">{number.format(item.error)}</td></tr>)}</tbody></table></div></section> : null}
    {tab === 'log' ? <><EngineLog events={snapshot.events || []} paused={paused} busy={busy || !token} onPause={() => setPaused(!paused)} onRefresh={() => void refresh()} onClear={() => void operate('log-clear')} /><AuditPanel audit={snapshot.audit} /></> : null}
    {tab === 'term' ? <EngineTerminal /> : null}
    {tab === 'settings' ? editor : null}
  </div>;
}
