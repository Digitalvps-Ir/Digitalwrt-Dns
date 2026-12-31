'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { latinDigitLocale } from '@/lib/latin-digit-locale';
import { EngineLog } from './engine-log';
import { EngineSettings } from './engine-settings';
import { EngineTerminal } from './engine-terminal';
import { Overview, type Bucket, type Metrics, type Status } from './overview';
import { engineRoutes, useEngineLanguage } from './workspace';
import { ClientExplorer, QueryExplorer, UpstreamOverview, type Leader, type Query, type Upstream } from './engine-observability';

const apiBase = '/cgi-bin/luci/admin/services/digitalwrt-dns-api/';
const number = new Intl.NumberFormat(latinDigitLocale('fa-IR'));

type Tab = 'dashboard' | 'query-log' | 'upstream-servers' | 'clients' | 'log' | 'term' | 'settings';
type Event = { timestamp: number; kind: string; upstream: number; reason: string };
type AuditEntry = { timestamp: number; client: string; group: string; domain: string | null; qtype: number | null; rcode: number; duration_us: number };
type Audit = { enabled: boolean; entries: AuditEntry[]; errors?: number; dropped?: number; read_error?: boolean; firewall?: {rules: number; errors: number; dropped: number} };
type Snapshot = {
  status?: Status; metrics?: Metrics; upstreams?: Upstream[]; queries?: Query[];
  domains?: Leader[]; clients?: Leader[]; hourly?: Bucket[]; daily?: Bucket[]; events?: Event[];
  audit?: Audit;
};

async function read<T>(kind: string): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(apiBase + kind, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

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

function AuditPanel({ audit }: { audit?: Audit }): React.JSX.Element {
  const [visible, setVisible] = React.useState(false);
  return <section className="dw-engine-panel">
    <div className="dw-engine-panel-head"><h2>ممیزی DNS</h2><Badge tone={audit?.enabled ? 'success' : 'neutral'}>{audit?.enabled ? 'فعال' : 'غیرفعال'}</Badge></div>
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
  const { label, rtl } = useEngineLanguage();
  const route = engineRoutes[tab];
  const Icon = route.icon;
  const [snapshot, setSnapshot] = React.useState<Snapshot>({});
  const [error, setError] = React.useState('');
  const [paused, setPaused] = React.useState(false);
  const [token, setToken] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [config, setConfig] = React.useState<string>();
  const [configError, setConfigError] = React.useState(false);
  const [configReady, setConfigReady] = React.useState(false);
  const [snapshotReady, setSnapshotReady] = React.useState(false);
  const [pendingEdit, setPendingEdit] = React.useState(false);
  const refreshInFlight = React.useRef(false);
  const hasEditor = tab === 'dashboard' || tab === 'settings';
  const SettingsTitle = tab === 'settings' ? 'h1' : 'h2';
  const [baseConfig, setBaseConfig] = React.useState<string>();
  const dirty = config !== baseConfig;
  const pendingChanges = dirty || pendingEdit;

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

  React.useEffect(() => {
    function notify(unsaved: boolean) {
      if (window.parent !== window) window.parent.postMessage({ kind: 'digitalwrt-draft-state', dirty: unsaved }, window.location.origin);
      window.dispatchEvent(new CustomEvent('digitalwrt-draft-state', { detail: unsaved }));
    }
    notify(pendingChanges);
    return () => notify(false);
  }, [pendingChanges]);

  const loadConfig = React.useCallback(async (): Promise<void> => {
    setConfigError(false);
    try {
      const data = await read<{ config: string }>('config');
      setConfig(data.config);
      setBaseConfig(data.config);
    } catch {
      setConfigError(true);
    } finally {
      setConfigReady(true);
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
    if (kinds.length === 0) { setSnapshotReady(true); return; }
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    const results = await Promise.allSettled(kinds.map(kind => read<Record<string, unknown>>(kind)));
    refreshInFlight.current = false;
    const next: Snapshot = {};
    for (const [index, result] of results.entries()) {
      if (result.status !== 'fulfilled') continue;
      const data = result.value;
      switch (kinds[index]) {
        case 'status': { next.status = data as Status; break; }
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
    setSnapshotReady(true);
    setError(results.every(result => result.status === 'rejected') ? 'دریافت داده از هسته ممکن نشد' : '');
  }, [tab]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  React.useEffect(() => {
    if (paused || tab === 'settings' || tab === 'term') return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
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
  const version = status?.version.split('.').map(Number);
  const profileSupport = version?.length === 3 && version.every(part => Number.isInteger(part) && part >= 0)
    ? version[0] > 0 || version[1] > 1 || (version[1] === 1 && version[2] >= 7)
    : undefined;
  const editor = config === undefined ? (
    <section id="dns-management" className="dw-engine-panel dw-settings-panel" aria-labelledby="dns-settings-title">
      <SettingsTitle id="dns-settings-title">{label('مدیریت DNS', 'DNS settings')}</SettingsTitle>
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
      busy={busy} ready={!!token} dirty={dirty} feedback={message} profileSupport={profileSupport} pageHeading={tab === 'settings'}
      onPendingEdit={setPendingEdit} />
  );

  return <div className="dw-engine-shell" dir={rtl ? 'rtl' : 'ltr'} data-dwd-content-ready={snapshotReady && (!hasEditor || configReady)}>
    {tab !== 'dashboard' && tab !== 'settings' && <header className="dwd-page-heading"><span><Icon aria-hidden="true" /></span><h1>{label(route.title[0], route.title[1])}</h1></header>}
    {error && tab !== 'dashboard' ? <div className="dw-engine-notice" role="alert">{error}</div> : null}
    {message && !hasEditor ? <p className="dw-engine-notice" role="status">{message}</p> : null}
    {tab === 'dashboard' && <Overview status={status} metrics={metrics} offline={!!error} domains={snapshot.domains ?? []}
      clients={snapshot.clients ?? []} hourly={snapshot.hourly ?? []} daily={snapshot.daily ?? []} exportPath={apiBase + 'metrics-export'}>
      {editor}
    </Overview>}
    {tab === 'query-log' ? <QueryExplorer rows={snapshot.queries} onRefresh={() => void refresh()} /> : null}
    {tab === 'upstream-servers' ? <UpstreamOverview rows={snapshot.upstreams} onRefresh={() => void refresh()} /> : null}
    {tab === 'clients' ? <ClientExplorer rows={snapshot.clients} /> : null}
    {tab === 'log' ? <><EngineLog events={snapshot.events || []} paused={paused} busy={busy || !token} onPause={() => setPaused(!paused)} onRefresh={() => void refresh()} onClear={() => void operate('log-clear')} /><AuditPanel audit={snapshot.audit} /></> : null}
    {tab === 'term' ? <EngineTerminal /> : null}
    {tab === 'settings' ? editor : null}
  </div>;
}
