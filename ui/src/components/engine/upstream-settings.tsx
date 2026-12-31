'use client';

import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import {
  decodeEndpoint, editResolvers, encodeResolver, isProtocol, parseHttpsResolverUrl, presets, readResolvers,
  resolverEndpoint, resolverIdentity, transports, validGroup,
  type Protocol, type Resolver, type ResolverLine,
} from '@/lib/upstream-config';

type Input = { protocol: Protocol; group: string; ip: string; port: string; host: string; path: string };

const emptyInput: Input = { protocol: 'udp', group: 'default', ip: '', port: '', host: '', path: '' };
const publicProtocols: Protocol[] = ['udp', 'tcp', 'dot', 'doh'];

export function UpstreamSettings({ config, onChange, disabled }: {
  config: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { i18n } = useTranslation();
  const rtl = !i18n.resolvedLanguage || i18n.resolvedLanguage.startsWith('fa');
  const label = (fa: string, en: string) => rtl ? fa : en;
  const formId = React.useId();
  const rows = readResolvers(config);
  const usesProxy = /^\s*proxy-(socks5|http)\s+\S/m.test(config);
  const supported = (protocol: Protocol) => !usesProxy || !['udp', 'doq', 'doh3'].includes(protocol);
  const [provider, setProvider] = React.useState<(typeof presets)[number]['id']>('cloudflare');
  const [presetProtocol, setPresetProtocol] = React.useState<Protocol>('doh');
  const [input, setInput] = React.useState<Input>(emptyInput);
  const [editing, setEditing] = React.useState<ResolverLine | null>(null);
  const [formOpen, setFormOpen] = React.useState(false);
  const [urlDraft, setUrlDraft] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [error, setError] = React.useState('');
  const transport = transports[input.protocol];
  const duplicate = (resolver: Resolver, except?: number) => rows.some(row =>
    row.line !== except && resolverIdentity(row) === resolverIdentity(resolver));

  function addPreset() {
    const preset = presets.find(item => item.id === provider);
    if (!preset || !supported(presetProtocol)) return;
    const candidates = preset.ips.flatMap(ip => {
      const result = resolverEndpoint(presetProtocol, {
        ip, port: '', host: presetProtocol === 'doh' ? preset.doh : preset.dot, path: '',
      });
      return result.endpoint ? [{ protocol: presetProtocol, group: 'default', endpoint: result.endpoint }] : [];
    });
    const additions = candidates.filter(row => !duplicate(row));
    if (rows.length + additions.length > 64) {
      setStatus(label('حداکثر 64 سرور بالادستی قابل تنظیم است', 'The resolver limit is 64'));
      return;
    }
    if (additions.length > 0) onChange(editResolvers(config, new Map(), additions));
    setStatus(additions.length > 0
      ? label(`${additions.length} سرور به پیش‌نویس اضافه شد`, `${additions.length} servers added to the draft`)
      : label('این سرورها قبلاً در گروه پیش‌فرض هستند', 'These servers are already in the default group'));
  }

  function showForm(row?: ResolverLine) {
    setEditing(row ?? null);
    setInput(row ? { ...decodeEndpoint(row.protocol, row.endpoint), protocol: row.protocol, group: row.group } : emptyInput);
    setError('');
    setUrlDraft('');
    setFormOpen(true);
  }

  function saveResolver() {
    const group = input.group.trim() || 'default';
    const result = resolverEndpoint(input.protocol, input);
    let issue = '';
    if (!validGroup(group)) issue = label('نام گروه باید 1 تا 32 حرف لاتین، عدد، خط تیره یا زیرخط داشته باشد', 'Use 1 to 32 ASCII letters, digits, hyphens or underscores for the group');
    else if (!editing && rows.length >= 64) issue = label('حداکثر 64 سرور بالادستی قابل تنظیم است', 'The resolver limit is 64');
    else if (!supported(input.protocol)) issue = label('این پروتکل با پروکسی فعلی سازگار نیست', 'This transport is unavailable with the current proxy');
    else if (result.error) {
      const fieldErrors = {
        ip: label('نشانی IPv4 یا IPv6 معتبر وارد کنید', 'Enter a valid IPv4 or IPv6 address'),
        port: label('پورت باید بین 1 و 65535 باشد', 'Port must be between 1 and 65535'),
        host: label('نام دامنهٔ معتبر برای بررسی گواهی TLS وارد کنید', 'Enter the hostname used to verify the TLS certificate'),
        path: label('مسیر HTTPS باید با / شروع شود و # یا = نداشته باشد', 'The HTTPS path must start with / and cannot contain # or ='),
      };
      issue = fieldErrors[result.error];
    }
    if (issue) { setError(issue); return; }
    if (!result.endpoint) return;
    const resolver = { protocol: input.protocol, group, endpoint: result.endpoint };
    if (duplicate(resolver, editing?.line)) {
      setError(label('این سرور با همین پروتکل در گروه وجود دارد', 'This server and protocol already exist in the group'));
      return;
    }
    if (editing && !rows.some(row => row.line === editing.line && resolverIdentity(row) === resolverIdentity(editing))) {
      setError(label('فهرست تغییر کرده است. ویرایش را دوباره باز کنید', 'The list has changed. Open the editor again'));
      return;
    }
    onChange(editing
      ? editResolvers(config, new Map([[editing.line, encodeResolver(resolver)]]))
      : editResolvers(config, new Map(), [resolver]));
    setFormOpen(false);
    setStatus(label('پیش‌نویس به‌روز شد', 'Draft updated'));
  }

  function move(row: ResolverLine, delta: number) {
    const group = rows.filter(item => item.group === row.group);
    const target = group[group.findIndex(item => item.line === row.line) + delta];
    if (!target) return;
    onChange(editResolvers(config, new Map([[row.line, encodeResolver(target)], [target.line, encodeResolver(row)]])));
    setStatus(label('ترتیب سرورها تغییر کرد', 'Resolver order updated'));
  }

  return <div className="dw-upstream-manager" dir={rtl ? 'rtl' : 'ltr'}>
    <Card className="dw-upstream-card">
      <CardHeader><h3>{label('سرورهای آماده', 'Resolver catalog')}</h3></CardHeader>
      <CardContent className="dw-upstream-controls">
        <label><span>{label('ارائه‌دهنده', 'Provider')}</span>
          <NativeSelect value={provider} disabled={disabled || formOpen} onChange={event => {
            const selected = presets.find(item => item.id === event.target.value);
            if (selected) setProvider(selected.id);
          }}>
            {presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </NativeSelect>
        </label>
        <label><span>{label('پروتکل', 'Transport')}</span>
          <NativeSelect value={presetProtocol} disabled={disabled || formOpen} onChange={event => {
            if (isProtocol(event.target.value)) setPresetProtocol(event.target.value);
          }}>
            {publicProtocols.map(protocol => <option key={protocol} value={protocol} disabled={!supported(protocol)}>{transports[protocol].label}</option>)}
          </NativeSelect>
        </label>
        <button type="button" className="dw-upstream-primary" disabled={disabled || formOpen || !supported(presetProtocol)} onClick={addPreset}>
          {label('افزودن به گروه پیش‌فرض', 'Add to default group')}
        </button>
      </CardContent>
    </Card>
    <div className="dw-upstream-list-heading">
      <h3>{label('سرورهای پیکربندی‌شده', 'Configured resolvers')}</h3>
      <button type="button" disabled={disabled || formOpen} onClick={() => showForm()}>{label('+ سرور سفارشی', '+ Custom resolver')}</button>
    </div>
    {formOpen && <Card className="dw-upstream-card">
      <CardHeader><h3 id={formId}>{editing ? label('ویرایش سرور', 'Edit resolver') : label('سرور سفارشی', 'Custom resolver')}</h3></CardHeader>
      <CardContent>
        <form aria-labelledby={formId} onSubmit={event => { event.preventDefault(); saveResolver(); }}>
          <div className="dw-upstream-form-grid">
            <label><span>{label('پروتکل سفارشی', 'Custom transport')}</span>
              <NativeSelect autoFocus value={input.protocol} onChange={event => {
                const protocol = event.target.value;
                if (isProtocol(protocol)) setInput({ ...input, protocol, port: '' });
              }}>
                {(Object.keys(transports) as Protocol[]).map(protocol =>
                  <option key={protocol} value={protocol} disabled={!supported(protocol)}>{transports[protocol].label}</option>)}
              </NativeSelect>
            </label>
            <label><span>{label('گروه DNS', 'DNS group')}</span>
              <input dir="ltr" spellCheck={false} value={input.group} onChange={event => setInput({ ...input, group: event.target.value })} placeholder="default" />
            </label>
            <label><span>{label('نشانی IP سرور', 'Server IP address')}</span>
              <input dir="ltr" spellCheck={false} value={input.ip} onChange={event => setInput({ ...input, ip: event.target.value })} placeholder="192.0.2.53" />
            </label>
            <label><span>{label('پورت سرور', 'Server port')}</span>
              <input dir="ltr" inputMode="numeric" value={input.port} onChange={event => setInput({ ...input, port: event.target.value })} placeholder={transport.port} />
            </label>
              {transport.http && <label className="dw-upstream-url"><span>{label('نشانی کامل DoH', 'Full DoH URL')}</span>
                <div><input dir="ltr" spellCheck={false} value={urlDraft} onChange={event => setUrlDraft(event.target.value)} placeholder="https://dns.example.net/dns-query" />
                  <button type="button" disabled={!urlDraft.trim()} onClick={() => {
                    const parsed = parseHttpsResolverUrl(urlDraft);
                    if (!parsed) {
                      setError(label('نشانی HTTPS را بدون نام کاربری، رمز، query یا fragment وارد کنید', 'Enter an HTTPS URL without user info, a query or a fragment'));
                      return;
                    }
                    setError('');
                    setInput({ ...input, ...parsed });
                  }}>{label('پر کردن فیلدها', 'Fill fields')}</button></div>
              </label>}
            {transport.encrypted && <label><span>{label('نام سرور TLS', 'TLS hostname')}</span>
              <input dir="ltr" spellCheck={false} value={input.host} onChange={event => setInput({ ...input, host: event.target.value })} placeholder="dns.example.net" />
            </label>}
            {transport.http && <label><span>{label('مسیر HTTPS', 'HTTPS path')}</span>
              <input dir="ltr" spellCheck={false} value={input.path} onChange={event => setInput({ ...input, path: event.target.value })} placeholder="/dns-query" />
            </label>}
          </div>
          {error && <p className="dw-settings-warning" role="alert">{error}</p>}
          <div className="dw-upstream-actions">
            <button type="submit" className="dw-upstream-primary" disabled={disabled}>{label('ثبت در پیش‌نویس', 'Save to draft')}</button>
            <button type="button" onClick={() => setFormOpen(false)}>{label('انصراف', 'Cancel')}</button>
          </div>
        </form>
      </CardContent>
    </Card>}
    {rows.length > 0 ? <ul className="dw-upstream-list">{rows.map(row => {
      const group = rows.filter(item => item.group === row.group);
      const position = group.findIndex(item => item.line === row.line);
      const actionLabel = (fa: string, en: string) => `${label(fa, en)} ${row.endpoint}`;
      return <li key={row.line}>
        <div className="dw-upstream-row-info">
          <div className="dw-upstream-tags"><span className="dw-upstream-protocol">{transports[row.protocol].label}</span>
            <bdi>{row.group === 'default' ? label('گروه پیش‌فرض', 'Default group') : row.group}</bdi></div>
          <code dir="ltr">{row.endpoint}</code>
        </div>
        <div className="dw-upstream-actions">
          <button type="button" disabled={disabled || formOpen || position === 0} onClick={() => move(row, -1)} aria-label={actionLabel('بالاتر ببر', 'Move up')}>↑</button>
          <button type="button" disabled={disabled || formOpen || position === group.length - 1} onClick={() => move(row, 1)} aria-label={actionLabel('پایین‌تر ببر', 'Move down')}>↓</button>
          <button type="button" disabled={disabled || formOpen} onClick={() => showForm(row)} aria-label={actionLabel('ویرایش', 'Edit')}>{label('ویرایش', 'Edit')}</button>
          <button type="button" className="dw-upstream-remove" disabled={disabled || formOpen} aria-label={actionLabel('حذف', 'Remove')} onClick={() => {
            onChange(editResolvers(config, new Map([[row.line, '']])));
            setStatus(label('سرور از پیش‌نویس حذف شد', 'Resolver removed from the draft'));
          }}>{label('حذف', 'Remove')}</button>
        </div>
      </li>;
    })}</ul> : <p>{label('سروری در پیش‌نویس نیست', 'No resolvers in the draft')}</p>}
    <p className="dw-upstream-status" role="status">{status}</p>
  </div>;
}
