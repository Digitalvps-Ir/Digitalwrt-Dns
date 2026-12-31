'use client';

import * as React from 'react';
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined';
import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import DnsOutlined from '@mui/icons-material/DnsOutlined';
import SpeedOutlined from '@mui/icons-material/SpeedOutlined';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import { ListenerAddresses } from './listener-addresses';
import { useEngineLanguage } from './workspace';

import { UpstreamSettings } from './upstream-settings';
import { useTranslation } from 'react-i18next';
import { decodeEndpoint, listenerEndpoint, readResolvers, resolverEndpoint } from '@/lib/upstream-config';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { downloadText } from '@/lib/local-download';

type Field = {
  key: string;
  label: string;
  hint: string;
  kind?: 'boolean' | 'number' | 'repeat';
  min?: number;
  max?: number;
  placeholder?: string;
};

const groups: { title: string; en: string; description: string; fields: Field[] }[] = [
  { title: 'عمومی و شنود', en: 'General and listening', description: 'نشانی‌های شنود و ظرفیت پردازش هسته', fields: [
    { key: 'listen', label: 'نشانی اصلی DNS', hint: 'فرمت IP:port؛ روی X28 مسیر فعلی dnsmasq به این پورت وابسته است', placeholder: '127.0.0.1:6053' },
    { key: 'listen-extra', label: 'نشانی‌های شنود دیگر', hint: 'هر نشانی در یک خط؛ درخواست‌ها از قواعد عادی کلاینت و دامنه پیروی می‌کنند', kind: 'repeat', placeholder: '127.0.0.1:5353' },
    { key: 'workers', label: 'کارگرها', hint: 'بازه 1 تا 32', kind: 'number', min: 1, max: 32 },
    { key: 'timeout-ms', label: 'مهلت پاسخ (ms)', hint: 'بازه 50 تا 30000', kind: 'number', min: 50, max: 30000 },
    { key: 'control-listen', label: 'رابط کنترل', hint: 'فقط نشانی loopback؛ تغییر پورت، اتصال پنل LuCI را هم نیازمند اصلاح می‌کند', placeholder: '127.0.0.1:16081' },
  ] },
  { title: 'سرورهای بالادستی', en: 'Upstream servers', description: 'سرور آماده انتخاب کنید یا نشانی و پروتکل دلخواه را وارد کنید', fields: [
    { key: 'upstream', label: 'UDP', hint: 'IP:port', kind: 'repeat', placeholder: '1.1.1.1:53' },
    { key: 'tcp-upstream', label: 'TCP', hint: 'IP:port', kind: 'repeat', placeholder: '1.1.1.1:53' },
    { key: 'dot', label: 'DoT', hint: 'host=IP:port', kind: 'repeat', placeholder: 'dns.example.com=1.1.1.1:853' },
    { key: 'doh', label: 'DoH', hint: 'host/path=IP:port', kind: 'repeat', placeholder: 'dns.example.com/dns-query=1.1.1.1:443' },
    { key: 'doq', label: 'DoQ', hint: 'host=IP:port؛ درگاه QUIC معمولاً 853 است', kind: 'repeat', placeholder: 'dns.example.com=192.0.2.1:853' },
    { key: 'doh3', label: 'DoH3', hint: 'host/path=IP:port؛ درگاه HTTP/3 معمولاً 443 است', kind: 'repeat', placeholder: 'dns.example.com/dns-query=192.0.2.1:443' },
    { key: 'group-upstream', label: 'سرورهای گروه‌بندی‌شده', hint: 'گروه,پروتکل,مقصد؛ پروتکل udp، tcp، dot، doh، doq یا doh3', kind: 'repeat', placeholder: 'office,udp,192.0.2.1:53' },
    { key: 'retry-servfail', label: 'تلاش دوباره هنگام SERVFAIL', hint: 'روی سرور بالادستی بعدی تلاش می‌کند', kind: 'boolean' },
  ] },
  { title: 'پروکسی و TLS', en: 'Proxy and TLS', description: 'مسیر خروج درخواست‌ها و گواهی سرورهای امن', fields: [
    { key: 'proxy-socks5', label: 'SOCKS5', hint: 'فقط TCP، DoT و DoH؛ پیکربندی هم‌زمان با UDP، DoQ یا DoH3 رد می‌شود', placeholder: '127.0.0.1:1080' },
    { key: 'proxy-http', label: 'HTTP proxy', hint: 'فقط یکی از دو نوع پروکسی مجاز است', placeholder: '127.0.0.1:8080' },
    { key: 'tls-ca-der', label: 'گواهی CA', hint: 'مسیر فایل DER روی خود مودم', placeholder: '/etc/digitalwrt-dns/ca.der' },
  ] },
  { title: 'DNS64', en: 'DNS64', description: 'برای شبکه‌ای که مترجم NAT64 دارد', fields: [
    { key: 'dns64', label: 'پیشوند NAT64', hint: 'همان پیشوند مترجم را وارد کنید. طول مجاز: 32، 40، 48، 56، 64 یا 96. مقدار خالی DNS64 را غیرفعال می‌کند.', placeholder: '64:ff9b::/96' },
  ] },
  { title: 'شنود امن و mDNS', en: 'Secure listeners and mDNS', description: 'شنود رمزنگاری‌شده با گواهی PEM و محدوده مجاز کلاینت‌ها', fields: [
    { key: 'dot-listen', label: 'شنود DoT', hint: 'IP:port روی مودم', placeholder: '127.0.0.1:8853' },
    { key: 'doh-listen', label: 'شنود DoH', hint: 'IP:port؛ مسیر /dns-query', placeholder: '127.0.0.1:8443' },
    { key: 'doq-listen', label: 'شنود DoQ', hint: 'IP:port روی مودم', placeholder: '127.0.0.1:8854' },
    { key: 'doh3-listen', label: 'شنود DoH3', hint: 'IP:port؛ مسیر /dns-query', placeholder: '127.0.0.1:8444' },
    { key: 'encrypted-allow', label: 'شبکه‌های مجاز', hint: 'شنود خارج از loopback به محدودهٔ مجاز IPv4 یا IPv6 نیاز دارد', kind: 'repeat', placeholder: '192.168.70.0/24' },
    { key: 'encrypted-cert', label: 'مسیر زنجیرهٔ گواهی', hint: 'فایل PEM روی مودم', placeholder: '/etc/digitalwrt-dns/server.pem' },
    { key: 'encrypted-key', label: 'مسیر کلید خصوصی', hint: 'مسیر فایل PEM روی مودم', placeholder: '/etc/digitalwrt-dns/server.key' },
    { key: 'mdns-interface', label: 'رابط LAN برای mDNS', hint: 'IPv4 رابط,شبکهٔ CIDR؛ نام‌های .local از همین شبکه درخواست می‌شوند', placeholder: '192.168.70.1,192.168.70.0/24' },
  ] },
  { title: 'کش و TTL', en: 'Cache and TTL', description: 'محدودیت حافظه و ماندگاری پاسخ‌ها', fields: [
    { key: 'cache-entries', label: 'ظرفیت کش', hint: 'بازه 0 تا 16384', kind: 'number', min: 0, max: 16384 },
    { key: 'ttl-min', label: 'حداقل TTL (s)', hint: 'بازه 0 تا 3600', kind: 'number', min: 0, max: 3600 },
    { key: 'serve-stale-seconds', label: 'مدت پاسخ منقضی (s)', hint: 'بازه 0 تا 3600', kind: 'number', min: 0, max: 3600 },
    { key: 'stale-refresh', label: 'تازه‌سازی پاسخ منقضی', hint: 'تنها وقتی مدت پاسخ منقضی بیش از 0 باشد', kind: 'boolean' },
    { key: 'cache-file', label: 'فایل کش', hint: 'مسیر روی مودم؛ نوشتن دوره‌ای روی فلش را فعال می‌کند', placeholder: '/etc/digitalwrt-dns/cache.bin' },
    { key: 'cache-checkpoint-seconds', label: 'فاصله ذخیره کش (s)', hint: 'بازه 1 تا 3600', kind: 'number', min: 1, max: 3600 },
  ] },
  { title: 'قوانین دامنه', en: 'Domain rules', description: 'قوانین سادهٔ exact و suffix؛ نقطه در ابتدای دامنه یعنی زیر دامنه‌ها', fields: [
    { key: 'address', label: 'پاسخ ثابت', hint: 'domain=IP؛ هر قانون در یک خط', kind: 'repeat', placeholder: 'host.example=192.0.2.1' },
    { key: 'cname', label: 'نام مستعار CNAME', hint: 'domain=target؛ نام مبدأ باید دقیق باشد', kind: 'repeat', placeholder: 'alias.example=host.example' },
    { key: 'txt-record', label: 'رکورد TXT', hint: 'domain=text؛ متن می‌تواند فاصله داشته باشد. حداکثر 1024 بایت UTF-8 برای هر رکورد', kind: 'repeat', placeholder: 'example=v=spf1 -all' },
    { key: 'srv-record', label: 'رکورد SRV', hint: 'domain=priority,weight,port,target؛ مقصد . یعنی سرویس در دسترس نیست', kind: 'repeat', placeholder: '_sip._tcp.example=10,5,5060,sip.example' },
    { key: 'https-record', label: 'رکورد HTTPS', hint: 'domain=priority,target;alpn=h2,h3;port=443', kind: 'repeat', placeholder: 'example.test=1,.;alpn=h2,h3' },
    { key: 'svcb-record', label: 'رکورد SVCB', hint: 'domain=priority,target؛ پارامترها را با ; جدا کنید', kind: 'repeat', placeholder: '_example.example.test=1,edge.example.test;port=8443' },
    { key: 'hosts-file', label: 'فایل‌های hosts', hint: 'هر مسیر روی مودم در یک خط؛ حداکثر 256 KiB و 4096 نام در هر فایل', kind: 'repeat', placeholder: '/etc/digitalwrt-dns/hosts' },
    { key: 'block', label: 'دامنه‌های مسدود', hint: 'هر دامنه در یک خط', kind: 'repeat', placeholder: '.ads.example' },
    { key: 'block-file', label: 'فایل‌های مسدودسازی', hint: 'هر مسیر روی مودم در یک خط', kind: 'repeat', placeholder: '/etc/digitalwrt-dns/block.txt' },
    { key: 'domain-set', label: 'فایل فهرست دامنه', hint: 'نام فهرست,مسیر فایل روی مودم؛ در فایل هر دامنه یک خط و نقطهٔ آغاز برای زیردامنه‌هاست', kind: 'repeat', placeholder: 'office,/etc/digitalwrt-dns/office.txt' },
    { key: 'domain-set-entry', label: 'ورودی مستقیم فهرست', hint: 'نام فهرست,دامنه؛ می‌توانید چند دامنه برای یک فهرست وارد کنید', kind: 'repeat', placeholder: 'office,.internal.example' },
    { key: 'domain-set-block', label: 'مسدودسازی فهرست', hint: 'نام فهرست را با @ وارد کنید', kind: 'repeat', placeholder: '@ads' },
    { key: 'domain-set-address', label: 'پاسخ ثابت برای فهرست', hint: '@فهرست=IP', kind: 'repeat', placeholder: '@office=192.0.2.10' },
    { key: 'domain-group', label: 'هدایت دامنه یا فهرست', hint: 'domain=group یا @فهرست=group؛ نقطه در ابتدا یعنی دامنه و زیردامنه‌ها', kind: 'repeat', placeholder: '@office=office' },
  ] },
  { title: 'قوانین کلاینت', en: 'Client rules', description: 'برای اعمال قانون هر دستگاه، درخواست DNS باید مستقیم به هسته برسد', fields: [
    { key: 'mac-interface', label: 'رابط LAN برای تشخیص MAC', hint: 'نام رابط محلی، مانند br-lan؛ IP دستگاه از جدول همسایهٔ همین رابط بررسی می‌شود', placeholder: 'br-lan' },
    { key: 'client-group', label: 'هدایت کلاینت به گروه', hint: 'IP، CIDR یا mac:aa:bb:cc:dd:ee:ff=group', kind: 'repeat', placeholder: 'mac:02:00:00:00:00:01=office' },
    { key: 'client-block', label: 'مسدودسازی برای کلاینت', hint: 'IP، CIDR یا MAC=domain یا @فهرست', kind: 'repeat', placeholder: 'mac:02:00:00:00:00:01=@ads' },
  ] },
  { title: 'فیلتر پاسخ IP و ECS', en: 'IP filters and ECS', description: 'کنترل پاسخ بالادستی و ارسال اختیاری پیشوند ثابت؛ پاسخ‌های ECS کش نمی‌شوند', fields: [
    { key: 'ip-allow', label: 'استثنای مجاز', hint: 'IP یا CIDR؛ اولویت آن از رد و NXDOMAIN بالاتر است', kind: 'repeat', placeholder: '192.0.2.20/32' },
    { key: 'ip-require', label: 'فهرست IPهای مجاز', hint: 'در صورت تنظیم، فقط پاسخ‌های داخل محدودهٔ همان خانواده پذیرفته می‌شوند', kind: 'repeat', placeholder: '192.0.2.0/24' },
    { key: 'ip-deny', label: 'رد پاسخ و تلاش مجدد', hint: 'IP یا CIDR؛ کل پاسخ حاوی این IP کنار گذاشته می‌شود و بالادستی بعدی بررسی می‌شود', kind: 'repeat', placeholder: '198.51.100.0/24' },
    { key: 'ip-ignore', label: 'نادیده‌گرفتن پاسخ حاوی IP', hint: 'همان رفتار رد پاسخ برای فهرست IPهای نادیده‌گرفتنی', kind: 'repeat', placeholder: '203.0.113.53' },
    { key: 'ip-nxdomain', label: 'بازگرداندن NXDOMAIN', hint: 'IP یا CIDR پاسخ‌های جعلی شناخته‌شده', kind: 'repeat', placeholder: '203.0.113.0/24' },
    { key: 'ip-alias', label: 'جایگزینی IP پاسخ', hint: 'CIDR=IP از همان خانواده؛ ویژهٔ پاسخ‌های بدون امضا', kind: 'repeat', placeholder: '192.0.2.10=192.0.2.20' },
    { key: 'ip-rule-file', label: 'فایل قواعد IP', hint: 'نوع,مسیر فایل؛ نوع allow، require، deny، ignore، nxdomain یا alias', kind: 'repeat', placeholder: 'deny,/etc/digitalwrt-dns/deny-ip.txt' },
    { key: 'ecs-prefix', label: 'پیشوند ثابت ECS', hint: 'یک CIDR برای هر خانواده؛ IPv4 حداکثر /24 و IPv6 حداکثر /56. مقدار خالی یعنی خاموش.', kind: 'repeat', placeholder: '192.0.2.0/24' },
  ] },
  { title: 'مجموعه‌های فایروال', en: 'Firewall sets', description: 'ثبت IP پاسخ در مجموعه‌های زمان‌دار؛ نام دامنه یا @فهرست پذیرفته می‌شود', fields: [
    { key: 'ipset', label: 'مجموعهٔ ipset', hint: 'domain=نسخه IP,نام مجموعه؛ مجموعه باید با timeout ساخته شود', kind: 'repeat', placeholder: '@office=4,dns4' },
    { key: 'nftset', label: 'مجموعهٔ nftables', hint: 'domain=نسخه IP,family,table,set؛ مجموعه باید با timeout ساخته شود', kind: 'repeat', placeholder: '@office=4,inet,fw4,dns4' },
    { key: 'nftset-ipset-map', label: 'نگاشت nftset به ipset در X28', hint: 'نسخه IP,family,table,set=نام ipset موجود؛ برای فایروال fw3', kind: 'repeat', placeholder: '4,inet,fw4,dns4=dwrt_dns4' },
  ] },
  { title: 'گزارش و آمار', en: 'Logs and analytics', description: 'سقف‌های حافظهٔ تاریخچه و داده‌های داشبورد', fields: [
    { key: 'query-log-entries', label: 'تاریخچه درخواست', hint: 'بازه 0 تا 4096؛ مقدار 0 تاریخچه را خاموش می‌کند', kind: 'number', min: 0, max: 4096 },
    { key: 'analytics-entries', label: 'دامنه‌ها و کلاینت‌ها', hint: 'بازه 0 تا 256', kind: 'number', min: 0, max: 256 },
    { key: 'event-log-entries', label: 'رویدادهای هسته', hint: 'بازه 0 تا 512', kind: 'number', min: 0, max: 512 },
    { key: 'audit-file', label: 'فایل ممیزی DNS', hint: 'مسیر مطلق روی مودم. خالی یعنی ممیزی خاموش است', placeholder: '/etc/digitalwrt-dns/audit.ndjson' },
    { key: 'audit-file-limit-kib', label: 'سقف هر فایل ممیزی (KiB)', hint: 'بازه 16 تا 1024. پیش‌فرض 256 است', kind: 'number', min: 16, max: 1024, placeholder: '256' },
    { key: 'audit-archives', label: 'تعداد آرشیوهای ممیزی', hint: 'بازه 0 تا 4. مقدار 0 فقط فایل فعال را نگه می‌دارد. پیش‌فرض 1 است', kind: 'number', min: 0, max: 4, placeholder: '1' },
    { key: 'audit-names', label: 'ثبت نام دامنه در ممیزی', hint: 'پیش‌فرض خاموش است؛ IP کلاینت و وضعیت پاسخ همچنان ثبت می‌شوند', kind: 'boolean' },
    { key: 'time-buckets', label: 'نمودارهای زمانی', hint: 'شمارش ساعتی و روزانه در حافظه', kind: 'boolean' },
  ] },
];

const listenerGroup = 0;
const upstreamGroup = 1;
const categories = [
  { title: 'سرویس DNS', en: 'DNS service', sections: [0, 1, 5, 10] },
  { title: 'مسیر و امنیت', en: 'Transport and security', sections: [2, 3, 4] },
  { title: 'قوانین و فایروال', en: 'Rules and firewall', sections: [6, 7, 8, 9] },
];
const profileKey = 'listen-profile';
const knownKeys = new Set([profileKey, ...groups.flatMap(group => group.fields.map(field => field.key))]);

function readValues(config: string, key: string): string[] {
  return config.split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^([^#\s]+)\s+(\S.*)$/);
    return match?.[1] === key ? [match[2].trim()] : [];
  });
}

function writeValues(config: string, key: string, values: string[]): string {
  const lines = config.split(/\r?\n/);
  const matcher = new RegExp(`^\\s*${key}\\s+`);
  const first = lines.findIndex(line => matcher.test(line));
  const kept = lines.filter(line => !matcher.test(line));
  const insertAt = first === -1 ? Math.max(0, kept.length - (kept.at(-1) === '' ? 1 : 0)) : first;
  kept.splice(insertAt, 0, ...values.map(value => `${key} ${value}`));
  return kept.join('\n').replace(/\n*$/, '\n');
}

function otherListeners(config: string) {
  return ['listen', 'listen-extra', 'control-listen'].flatMap(key => readValues(config, key));
}

function ListenerProfiles({ config, onChange, disabled }: { config: string; onChange: (value: string) => void; disabled: boolean }) {
  const { i18n } = useTranslation();
  const rtl = !i18n.resolvedLanguage || i18n.resolvedLanguage.startsWith('fa');
  const label = (fa: string, en: string) => rtl ? fa : en;
  const profiles = readValues(config, profileKey);
  const resolverGroups = [...new Set(readResolvers(config).map(server => server.group))];
  const [ip, setIp] = React.useState('');
  const [port, setPort] = React.useState('');
  const [group, setGroup] = React.useState('default');
  const [editing, setEditing] = React.useState<{ index: number; line: string }>();
  const [error, setError] = React.useState('');

  function reset() {
    setIp('');
    setPort('');
    setGroup('default');
    setEditing(undefined);
    setError('');
  }

  function save() {
    const { endpoint } = resolverEndpoint('udp', { ip, port, host: '', path: '' });
    if (!port.trim() || !endpoint) {
      setError(label('نشانی IPv4 یا IPv6 معتبر و پورت 1 تا 65535 وارد کنید', 'Enter a valid IPv4 or IPv6 address and a port from 1 to 65535'));
      return;
    }
    if (!resolverGroups.includes(group)) {
      setError(label('گروهی با حداقل یک سرور بالادستی انتخاب کنید', 'Select a group with at least one upstream server'));
      return;
    }
    if (editing && profiles[editing.index] !== editing.line) {
      setError(label('فهرست تغییر کرده است. ویرایش را دوباره باز کنید', 'The list has changed. Open the editor again'));
      return;
    }
    const used = [...otherListeners(config), ...profiles.flatMap((line, index) => index === editing?.index ? [] : [line.split(',')[0]])];
    if (used.some(address => listenerEndpoint(address) === endpoint)) {
      setError(label('این نشانی قبلاً برای شنود یا کنترل استفاده شده است', 'This address is already in use for listening or control'));
      return;
    }
    if (!editing && profiles.length + readValues(config, 'listen-extra').length >= 7) {
      setError(label('حداکثر 7 نشانی علاوه بر شنود اصلی قابل تعریف است', 'Up to 7 addresses can be added to the primary listener'));
      return;
    }
    const line = `${endpoint},${group}`;
    const next = editing ? profiles.map((value, index) => index === editing.index ? line : value) : [...profiles, line];
    onChange(writeValues(config, profileKey, next));
    reset();
  }

  return <div dir={rtl ? 'rtl' : 'ltr'} className="dw-upstream-manager">
    <Card className="dw-upstream-card">
      <CardHeader>
        <h3>{label('شنود UDP و TCP با گروه بالادستی جدا', 'UDP and TCP listeners by upstream group')}</h3>
        <p className="dw-upstream-status">{label('این نشانی همیشه از گروه انتخابی استفاده می‌کند و کش اصلی را کنار می‌گذارد.', 'Each address uses its selected group and bypasses the primary cache.')}</p>
      </CardHeader>
      <CardContent>
        <div className="dw-upstream-form-grid">
          <label><span>{label('نشانی IP', 'IP address')}</span><input dir="ltr" value={ip} placeholder="127.0.0.1" spellCheck={false} disabled={disabled} onChange={event => setIp(event.target.value)} /></label>
          <label><span>{label('پورت', 'Port')}</span><input dir="ltr" inputMode="numeric" value={port} placeholder="6553" maxLength={5} disabled={disabled} onChange={event => setPort(event.target.value)} /></label>
          <label><span>{label('گروه بالادستی', 'Upstream group')}</span>
            <NativeSelect dir="ltr" value={resolverGroups.includes(group) ? group : ''} disabled={disabled} onChange={event => setGroup(event.target.value)}>
              <option value="" disabled>{label('انتخاب گروه', 'Select group')}</option>
              {resolverGroups.map(name => <option key={name}>{name}</option>)}
            </NativeSelect>
          </label>
        </div>
        <div className="dw-upstream-actions">
          <Button className="dw-upstream-primary" disabled={disabled} onClick={save}>{editing ? label('به‌روزرسانی پیش‌نویس', 'Update draft') : label('افزودن شنود', 'Add listener')}</Button>
          {editing && <Button onClick={reset}>{label('انصراف', 'Cancel')}</Button>}
        </div>
        {error && <p className="dw-settings-warning" role="alert">{error}</p>}
      </CardContent>
    </Card>
    {profiles.length > 0 && <ul className="dw-upstream-list">{profiles.map((line, index) => {
      const [address, name] = line.split(',');
      return <li key={`${index}:${line}`}>
        <div className="dw-upstream-row-info"><code dir="ltr">{address}</code><code dir="ltr">{name}</code></div>
        <div className="dw-upstream-actions">
          <Button disabled={disabled} onClick={() => {
            const decoded = decodeEndpoint('udp', address);
            setIp(decoded.ip);
            setPort(decoded.port);
            setGroup(name ?? '');
            setEditing({ index, line });
            setError('');
          }}>{label('ویرایش', 'Edit')}</Button>
          <Button className="dw-upstream-remove" disabled={disabled} onClick={() => {
            onChange(writeValues(config, profileKey, profiles.filter((_, current) => current !== index)));
            reset();
          }}>{label('حذف', 'Remove')}</Button>
        </div>
      </li>;
    })}</ul>}
  </div>;
}

function exactDnsName(value: string): boolean {
  if (value === '.') return true;
  const name = value.replace(/\.$/, '');
  return name.length <= 253 && name.split('.').every(label => /^[a-z0-9_-]{1,63}$/i.test(label));
}

function validationIssues(config: string): string[] {
  const issues: string[] = [];
  for (const group of groups) for (const field of group.fields) for (const value of readValues(config, field.key)) {
    if (field.key !== 'txt-record' && /\s/.test(value)) issues.push(`${field.label}: فاصله در مقدار مجاز نیست`);
    if (field.kind === 'number' && (!/^\d+$/.test(value) || Number(value) < (field.min ?? 0) || Number(value) > (field.max ?? Number.MAX_SAFE_INTEGER))) {
      issues.push(`${field.label}: مقدار باید بین ${field.min ?? 0} و ${field.max ?? Number.MAX_SAFE_INTEGER} باشد`);
    }
    if (field.kind === 'boolean' && value !== 'yes' && value !== 'no') issues.push(`${field.label}: فقط yes یا no مجاز است`);
    if (['doh', 'doh3'].includes(field.key) && !/^[^/=\s]+\/[^=\s]+=[^\s]+:\d+$/.test(value)) issues.push(`${field.label}: قالب باید host/path=IP:port باشد`);
    if (['dot', 'doq'].includes(field.key) && !/^[^/=\s]+=[^\s]+:\d+$/.test(value)) issues.push(`${field.label}: قالب باید host=IP:port باشد`);
    if (field.key === 'dns64' && !/^[0-9a-f]*:[0-9a-f:]+\/(32|40|48|56|64|96)$/i.test(value)) issues.push('DNS64: پیشوند IPv6 را به شکل CIDR بنویسید');
    if (field.key === 'cname') {
      const parts = value.split('=');
      if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0].startsWith('.') || parts[1].startsWith('.') || parts[0].replace(/\.$/, '').toLowerCase() === parts[1].replace(/\.$/, '').toLowerCase()) issues.push('CNAME: قالب باید domain=target با دو نام متفاوت باشد');
    }
    if (field.key === 'txt-record' || field.key === 'srv-record') {
      const separator = value.indexOf('=');
      if (separator <= 0 || !exactDnsName(value.slice(0, separator))) {
        issues.push(`${field.label}: پیش از = نام دقیق دامنه را وارد کنید`);
        continue;
      }
      const data = value.slice(separator + 1);
      if (field.key === 'txt-record') {
        if (new TextEncoder().encode(data).length > 1024 || /\p{Cc}/u.test(data)) {
          issues.push('TXT: حداکثر 1024 بایت متن بدون نویسهٔ کنترلی مجاز است');
        }
      } else {
        const parts = data.split(',');
        if (parts.length !== 4 || !exactDnsName(parts[3] ?? '') ||
            !parts.slice(0, 3).every(part => /^\d+$/.test(part) && Number(part) <= 65535)) {
          issues.push('SRV: اولویت، وزن و پورت باید بین 0 و 65535 باشند و مقصد نام دامنه یا . باشد');
        }
      }
    }
  }
  const upstreams = readResolvers(config);
  const profiles = readValues(config, profileKey);
  const used = new Set<string>();
  for (const key of ['listen', 'listen-extra', 'control-listen']) {
    const values = readValues(config, key);
    for (const address of key === 'listen-extra' ? values : values.slice(-1)) {
      const endpoint = listenerEndpoint(address);
      if (!endpoint) {
        issues.push(`نشانی یا پورت نامعتبر است (${address})`);
        continue;
      }
      if (key === 'control-listen' && !endpoint.startsWith('127.') && !endpoint.startsWith('[::1]:')) {
        issues.push('رابط کنترل باید فقط روی loopback باشد');
      }
      if (used.has(endpoint)) issues.push(`نشانی شنود یا کنترل تکراری است (${address})`);
      used.add(endpoint);
    }
  }
  if (profiles.length + readValues(config, 'listen-extra').length > 7) issues.push('حداکثر 7 نشانی علاوه بر شنود اصلی قابل تعریف است');
  for (const profile of profiles) {
    const [address, group, invalid] = profile.split(',');
    const endpoint = listenerEndpoint(address);
    if (!endpoint || invalid !== undefined) issues.push('شنود با گروه جدا: قالب باید IP:port,group باشد');
    else if (used.has(endpoint)) issues.push(`نشانی شنود تکراری است (${address})`);
    if (endpoint) used.add(endpoint);
    if (!upstreams.some(server => server.group === group)) issues.push(`گروه بالادستی شنود ${address} در فهرست سرورها وجود ندارد`);
  }
  if (upstreams.length > 64) issues.push('حداکثر 64 سرور بالادستی قابل تنظیم است');
  if (!upstreams.some(server => server.group === 'default')) issues.push('حداقل یک سرور بالادستی در گروه پیش‌فرض لازم است');
  if (readValues(config, 'proxy-socks5').length > 0 && readValues(config, 'proxy-http').length > 0) issues.push('فقط یک نوع پروکسی قابل استفاده است');
  if ((readValues(config, 'proxy-socks5').length > 0 || readValues(config, 'proxy-http').length > 0)
    && upstreams.some(server => ['udp', 'doq', 'doh3'].includes(server.protocol))) issues.push('پروکسی فعلی با UDP، DoQ و DoH3 سازگار نیست. TCP، DoT یا DoH انتخاب کنید');
  if (readValues(config, 'stale-refresh').includes('yes') && !readValues(config, 'serve-stale-seconds').some(value => Number(value) > 0)) issues.push('برای تازه‌سازی پاسخ منقضی، مدت پاسخ منقضی باید بیشتر از 0 باشد');
  return [...new Set(issues)];
}

export function EngineSettings({ config, onChange, onSave, onCheck, onFlush, busy, ready, dirty, feedback, profileSupport, pageHeading, onPendingEdit }: {
  config: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCheck: () => void;
  onFlush: () => void;
  busy: boolean;
  ready: boolean;
  dirty: boolean;
  feedback?: string;
  profileSupport?: boolean;
  pageHeading?: boolean;
  onPendingEdit: (dirty: boolean) => void;
}): React.JSX.Element {
  const { label, rtl } = useEngineLanguage();
  const [mode, setMode] = React.useState<'form' | 'raw'>('form');
  const [selected, setSelected] = React.useState(0);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const picker = React.useRef<HTMLInputElement>(null);
  const tools = React.useRef<HTMLDetailsElement>(null);
  const sectionToggle = React.useRef<HTMLButtonElement>(null);
  const sectionNavigation = React.useRef<HTMLElement>(null);
  const sectionList = React.useId();
  const [sectionOpen, setSectionOpen] = React.useState(false);
  const [importGeneration, setImportGeneration] = React.useState(0);
  const [fileStatus, setFileStatus] = React.useState('');
  const [pendingListener, setPendingListener] = React.useState(false);

  React.useEffect(() => {
    function dismiss(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (!sectionNavigation.current?.contains(target)) setSectionOpen(false);
      if (tools.current?.open && !tools.current.contains(target)) tools.current.open = false;
    }
    document.addEventListener('click', dismiss);
    const outerDocument = window.parent === window ? undefined : window.frameElement?.ownerDocument;
    outerDocument?.addEventListener('click', dismiss);
    return () => {
      document.removeEventListener('click', dismiss);
      outerDocument?.removeEventListener('click', dismiss);
    };
  }, []);

  function setListenerPending(pending: boolean) {
    setPendingListener(pending);
    onPendingEdit(pending);
  }
  async function loadFile(file: File | undefined) {
    if (!file) return;
    if (file.size === 0 || file.size > 65536) {
      setFileStatus('فایل تنظیمات باید بین 1 بایت و 64 KiB باشد');
      return;
    }
    try {
      const text = new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer());
      if (text.includes(String.fromCharCode(0))) {
        setFileStatus('فایل تنظیمات باید متن UTF-8 معتبر باشد');
        return;
      }
      setDrafts({});
      setListenerPending(false);
      setImportGeneration(previous => previous + 1);
      onChange(text.replaceAll('\r\n', '\n'));
      setFileStatus('فایل در پیش‌نویس باز شد. پس از بررسی، اعتبارسنجی و ذخیره را بزنید');
    } catch {
      setFileStatus('خواندن فایل متنی تنظیمات ممکن نشد');
    }
  }
  const unknown = config.split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^([^#\s]+)\s+/);
    return match && !knownKeys.has(match[1]) ? [match[1]] : [];
  });
  const issues = validationIssues(config);
  const invalid = issues.length > 0;
  const activeSection = groups[selected];
  const sectionTitle = label(activeSection.title, activeSection.en);
  const Title = pageHeading ? 'h1' : 'h2';
  const update = (field: Field, value: string): void => {
    const values = field.kind === 'repeat' ? value.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : value ? [value.trim()] : [];
    onChange(writeValues(config, field.key, values));
  };

  function closeSectionMenu() {
    setSectionOpen(false);
    sectionToggle.current?.focus();
  }

  function runFileAction(action: () => void) {
    if (tools.current) {
      tools.current.open = false;
      tools.current.querySelector('summary')?.focus();
    }
    action();
  }

  function renderField(field: Field, shortLabel = field.label, showHint = true, unit?: string) {
    const values = readValues(config, field.key);
    const value = field.kind === 'repeat' ? drafts[field.key] ?? values.join('\n') : values.at(-1) || '';
    return <label className="dw-settings-field" key={field.key}>
      <span>{shortLabel}</span>
      {field.kind === 'boolean' ? <NativeSelect value={value} onChange={event => update(field, event.target.value)}>
        <option value="">{label('پیش‌فرض هسته', 'Engine default')}</option><option value="yes">{label('فعال', 'On')}</option><option value="no">{label('غیرفعال', 'Off')}</option>
      </NativeSelect> : field.kind === 'repeat' ? <textarea dir="ltr" spellCheck={false} rows={Math.max(2, Math.min(7, values.length + 1))}
        value={value} placeholder={field.placeholder} onChange={event => {
          setDrafts(previous => ({ ...previous, [field.key]: event.target.value }));
          update(field, event.target.value);
        }} onBlur={() => setDrafts(previous => { const next = { ...previous }; delete next[field.key]; return next; })} />
        : <div className="dwd-value-field" dir="ltr">
          <Input type={field.kind === 'number' ? 'number' : 'text'} className={unit ? 'dwd-value-input-unit' : ''}
            min={field.min} max={field.max} value={value} spellCheck={false}
            placeholder={field.placeholder} onChange={event => update(field, event.target.value)} />
          {unit && <span aria-hidden="true">{unit}</span>}
        </div>}
      {showHint && <small>{field.hint}</small>}
    </label>;
  }

  const general = groups[listenerGroup].fields;
  const controlField = general[4];
  const actions = <>
    {unknown.length > 0 ? <p className="dw-settings-warning" role="alert">دستورهای ناشناخته در فایل: {[...new Set(unknown)].join(', ')}. ذخیره فقط پس از اعتبارسنجی هسته انجام می‌شود.</p> : null}
    {invalid ? <div className="dw-settings-warning" role="alert"><strong>پیش از ذخیره این موارد را اصلاح کنید</strong><ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div> : null}
    <div className="dw-engine-toolbar dwd-settings-actions">
      <Button variant="default" disabled={busy || !ready || !dirty || invalid || pendingListener} onClick={onSave}>{label('ذخیره تنظیمات', 'Save settings')}</Button>
      <Button disabled={busy || !ready} onClick={onCheck}>{label('آزمون مسیر DNS', 'Test DNS path')}</Button>
      <Button disabled={busy || !ready} onClick={onFlush}>{label('پاک‌سازی کش', 'Flush cache')}</Button>
    </div>
    {pendingListener && <p className="dw-settings-unsaved" role="status">{label('ویرایش نشانی را در پیش‌نویس ثبت یا لغو کنید', 'Confirm or cancel the listener edit')}</p>}
    {dirty ? <p className="dw-settings-unsaved" role="status">تغییرات ذخیره نشده‌اند</p> : null}
    {feedback ? <p className="dw-engine-notice" role="status">{feedback}</p> : null}
    <details className="dw-settings-boundary"><summary>شرایط قواعد کلاینت</summary><p>اگر DNS از dnsmasq عبور کند، هسته IP خود مودم را می‌بیند. برای مسدودسازی یا انتخاب گروه بر اساس دستگاه، درخواست باید مستقیم به شنود هسته برسد.</p></details>
  </>;
  return <section id="dns-management" className="dw-engine-panel dw-settings-panel dwd-settings-studio"
    aria-labelledby="dns-settings-title" dir={rtl ? 'rtl' : 'ltr'}>
    <header className="dwd-settings-header">
      <div className="dwd-settings-heading-text">
        <span className="dwd-setting-icon"><TuneOutlined aria-hidden="true" /></span>
        <Title id="dns-settings-title">{label('مدیریت DNS', 'DNS settings')}</Title>
      </div>
      {mode === 'raw' && <Button className="dwd-small-action" onClick={() => setMode('form')}>
        <ArrowBackOutlined aria-hidden="true" />{label('بازگشت به فرم', 'Back to settings')}
      </Button>}
      <details className="dwd-file-menu" ref={tools} onKeyDown={event => {
        if (event.key === 'Escape' && tools.current?.open) {
          event.stopPropagation();
          runFileAction(() => {});
        }
      }}>
        <summary><FolderOutlined aria-hidden="true" />{label('ابزار فایل', 'File tools')}<ExpandMoreOutlined aria-hidden="true" /></summary>
        <div>
          <Button disabled={busy || !config} onClick={() => runFileAction(() => downloadText('digitalwrt-dns-engine.conf', config, 'text/plain'))}>
            {label('دریافت فایل تنظیمات', 'Download configuration')}
          </Button>
          <Button disabled={busy || !config} onClick={() => runFileAction(() => picker.current?.click())}>
            {label('باز کردن فایل در پیش‌نویس', 'Open file as draft')}
          </Button>
          {mode === 'form' && <Button onClick={() => runFileAction(() => {
            if (!pendingListener || window.confirm(label('ویرایش ثبت‌نشدهٔ نشانی کنار گذاشته شود؟', 'Discard the unconfirmed listener edit?'))) {
              setListenerPending(false);
              setMode('raw');
            }
          })}>
            {label('ویرایش متن پیکربندی', 'Edit configuration text')}
          </Button>}
        </div>
      </details>
      <input type="file" accept=".conf,.txt,text/plain" hidden ref={picker} onChange={event => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = '';
        if ((!dirty && !pendingListener) || window.confirm(label('پیش‌نویس فعلی با محتوای فایل جایگزین شود؟', 'Replace the draft with this file?'))) void loadFile(file);
      }} />
    </header>
    {fileStatus && <p className="dw-settings-file-status" role="status">{fileStatus}</p>}
    {mode === 'form' ? <div className="dwd-settings-layout">
      <nav ref={sectionNavigation} className="dwd-settings-navigation" aria-label={label('بخش‌های مدیریت DNS', 'DNS settings sections')}
        data-expanded={sectionOpen} onKeyDown={event => {
          if (event.key === 'Escape' && sectionOpen) { event.stopPropagation(); closeSectionMenu(); }
        }}>
        <button className="dwd-settings-trigger" type="button" ref={sectionToggle} aria-expanded={sectionOpen}
          aria-controls={sectionList} onClick={() => setSectionOpen(!sectionOpen)}>
          <span className="dwd-setting-icon"><TuneOutlined aria-hidden="true" /></span>
          <span><small>{label('بخش تنظیمات', 'Settings section')}</small><strong>{sectionTitle}</strong></span>
          <ExpandMoreOutlined className="dwd-settings-chevron" aria-hidden="true" />
        </button>
        <div className="dwd-settings-categories" id={sectionList}>
          {categories.map(category => <div key={category.en} className="dwd-settings-category">
            <h3>{label(category.title, category.en)}</h3>
            {category.sections.map(index => {
              const group = groups[index];
              return <button key={group.en} type="button" aria-pressed={selected === index} aria-controls="dns-settings-fields"
                onClick={() => {
                  if (index !== selected && pendingListener) {
                    if (!window.confirm(label('ویرایش ثبت‌نشدهٔ نشانی کنار گذاشته شود؟', 'Discard the unconfirmed listener edit?'))) return;
                    setListenerPending(false);
                  }
                  setSelected(index);
                  if (sectionOpen) closeSectionMenu();
                }}>{label(group.title, group.en)}</button>;
            })}
          </div>)}
        </div>
      </nav>
      <div id="dns-settings-fields" className="dw-settings-section">
        {selected === listenerGroup ? <div className="dwd-listener-settings">
          <article className="dwd-setting-card">
            <h3><span className="dwd-setting-icon"><DnsOutlined aria-hidden="true" /></span>{label('شنود DNS', 'DNS listeners')}</h3>
            {renderField(general[0], label('نشانی اصلی', 'Primary address'), false)}
            <ListenerAddresses key={importGeneration} addresses={readValues(config, 'listen-extra')}
              reserved={[...['listen', 'control-listen'].flatMap(key => readValues(config, key)), ...readValues(config, profileKey).map(value => value.split(',')[0])]}
              disabled={busy || !config} onEditingChange={setListenerPending}
              onChange={addresses => onChange(writeValues(config, 'listen-extra', addresses))} />
          </article>
          <article className="dwd-setting-card">
            <h3><span className="dwd-setting-icon"><SpeedOutlined aria-hidden="true" /></span>{label('پردازش درخواست', 'Request processing')}</h3>
            <div className="dwd-processing-grid">
              {renderField(general[2], label('کارگرها', 'Workers'), false)}
              {renderField(general[3], label('مهلت پاسخ', 'Response timeout'), false, 'ms')}
            </div>
          </article>
          <details className="dwd-listener-advanced">
            <summary><span className="dwd-setting-icon"><TuneOutlined aria-hidden="true" /></span>
              <strong>{label('شنود و کنترل پیشرفته', 'Advanced listening and control')}</strong><ExpandMoreOutlined aria-hidden="true" />
            </summary>
            <div>
              {renderField(controlField, label('رابط کنترل', 'Control listener'))}
              <small>{label('در X28، dnsmasq به نشانی و پورت اصلی وابسته است.', 'On X28, dnsmasq uses the primary listener address and port.')}</small>
              {profileSupport === true && <ListenerProfiles config={config} onChange={onChange} disabled={busy || !config} />}
              {profileSupport === false && <small>{label('شنود با گروه بالادستی جدا به هستهٔ 0.1.7 یا بالاتر نیاز دارد.', 'Dedicated upstream groups require engine 0.1.7 or newer.')}</small>}
            </div>
          </details>
        </div> : <>
          <div className="dw-settings-section-head"><div><h3>{sectionTitle}</h3>{rtl && <p>{activeSection.description}</p>}</div></div>
          {selected === upstreamGroup && <UpstreamSettings config={config} onChange={onChange} disabled={busy || !config} />}
          <div className="dw-settings-grid">{activeSection.fields.filter(field => selected !== upstreamGroup || field.key === 'retry-servfail').map(field => renderField(field))}</div>
        </>}
        {actions}
      </div>
    </div> : <><textarea className="dw-engine-config" dir="ltr" spellCheck={false} aria-label={label('پیکربندی هسته', 'Engine configuration')}
      value={config} onChange={event => onChange(event.target.value)} />{actions}</>}

  </section>;
}
