export const transports = {
  udp: { directive: 'upstream', label: 'UDP', port: '53', encrypted: false, http: false },
  tcp: { directive: 'tcp-upstream', label: 'TCP', port: '53', encrypted: false, http: false },
  dot: { directive: 'dot', label: 'DoT', port: '853', encrypted: true, http: false },
  doh: { directive: 'doh', label: 'DoH', port: '443', encrypted: true, http: true },
  doq: { directive: 'doq', label: 'DoQ', port: '853', encrypted: true, http: false },
  doh3: { directive: 'doh3', label: 'DoH3', port: '443', encrypted: true, http: true },
} as const;

export type Protocol = keyof typeof transports;
export type Resolver = { protocol: Protocol; group: string; endpoint: string };
export type ResolverLine = Resolver & { line: number };

export const presets = [
  { id: 'cloudflare', name: 'Cloudflare', ips: ['1.1.1.1', '1.0.0.1'], doh: 'cloudflare-dns.com', dot: 'one.one.one.one' },
  { id: 'google', name: 'Google Public DNS', ips: ['8.8.8.8', '8.8.4.4'], doh: 'dns.google', dot: 'dns.google' },
  { id: 'quad9', name: 'Quad9', ips: ['9.9.9.9', '149.112.112.112'], doh: 'dns.quad9.net', dot: 'dns.quad9.net' },
  { id: 'adguard', name: 'AdGuard DNS', ips: ['94.140.14.14', '94.140.15.15'], doh: 'dns.adguard-dns.com', dot: 'dns.adguard-dns.com' },
  { id: 'cloudflare-security', name: 'Cloudflare Security', ips: ['1.1.1.2', '1.0.0.2'], doh: 'security.cloudflare-dns.com', dot: 'security.cloudflare-dns.com' },
  { id: 'cloudflare-family', name: 'Cloudflare Family', ips: ['1.1.1.3', '1.0.0.3'], doh: 'family.cloudflare-dns.com', dot: 'family.cloudflare-dns.com' },
  { id: 'quad9-unfiltered', name: 'Quad9 Unfiltered', ips: ['9.9.9.10', '149.112.112.10'], doh: 'dns10.quad9.net', dot: 'dns10.quad9.net' },
  { id: 'adguard-family', name: 'AdGuard Family', ips: ['94.140.14.15', '94.140.15.16'], doh: 'family.adguard-dns.com', dot: 'family.adguard-dns.com' },
] as const;

export function isProtocol(value: string): value is Protocol {
  return Object.hasOwn(transports, value);
}

function configLines(config: string) {
  return config.replace(/\r?\n$/, '').split(/\r?\n/);
}

export function readResolvers(config: string): ResolverLine[] {
  return configLines(config).flatMap((line, index) => {
    const parsed = line.trim().match(/^(\S+)\s+(\S.*)$/);
    if (!parsed) return [];
    const [, directive, value] = parsed;
    if (directive === 'group-upstream') {
      const match = value.match(/^([^,]+),([^,]+),(.+)$/);
      if (!match || !isProtocol(match[2])) return [];
      return [{ line: index, group: match[1], protocol: match[2], endpoint: match[3] }];
    }
    const protocol = (Object.keys(transports) as Protocol[]).find(key => transports[key].directive === directive);
    return protocol ? [{ line: index, group: 'default', protocol, endpoint: value }] : [];
  });
}

export function encodeResolver(resolver: Resolver) {
  return resolver.group === 'default'
    ? `${transports[resolver.protocol].directive} ${resolver.endpoint}`
    : `group-upstream ${resolver.group},${resolver.protocol},${resolver.endpoint}`;
}

export function editResolvers(config: string, updates: ReadonlyMap<number, string>, additions: Resolver[] = []) {
  const lines = configLines(config).flatMap((line, index) => updates.get(index) === '' ? [] : [updates.get(index) ?? line]);
  return [...lines, ...additions.map(resolver => encodeResolver(resolver))].join('\n').replace(/\n*$/, '\n');
}

function ipLiteral(value: string): string | undefined {
  const ip = value.replace(/^\[([^\]]+)\]$/, '$1');
  if (ip.includes(':') && /^[0-9a-f:.]+$/i.test(ip)) {
    try { return new URL(`http://[${ip}]`).hostname; } catch { return undefined; }
  }
  const bytes = ip.split('.');
  if (bytes.length === 4 && bytes.every(byte => /^(0|[1-9]\d{0,2})$/.test(byte) && Number(byte) <= 255)) return ip;
}

function hostName(value: string) {
  return value.length <= 253 && value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export function resolverEndpoint(protocol: Protocol, input: { ip: string; port: string; host: string; path: string }) {
  const transport = transports[protocol];
  const ip = ipLiteral(input.ip.trim());
  if (!ip) return { error: 'ip' } as const;
  const port = input.port.trim() || transport.port;
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return { error: 'port' } as const;
  const address = `${ip}:${Number(port)}`;
  if (!transport.encrypted) return { endpoint: address } as const;
  const host = input.host.trim().toLowerCase();
  if (!hostName(host)) return { error: 'host' } as const;
  if (!transport.http) return { endpoint: `${host}=${address}` } as const;
  const path = input.path.trim() || '/dns-query';
  if (!path.startsWith('/') || path.length > 512 || !/^[\u0021-\u007E]+$/.test(path) || /[=#]/.test(path)) {
    return { error: 'path' } as const;
  }
  return { endpoint: `${host}${path}=${address}` } as const;
}

export function parseHttpsResolverUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !hostName(url.hostname) || url.pathname.includes('=')) return;
    return { host: url.hostname, path: url.pathname === '/' ? '/dns-query' : url.pathname, port: url.port || '443' };
  } catch {
    return;
  }
}
export function decodeEndpoint(protocol: Protocol, endpoint: string) {
  const split = transports[protocol].encrypted ? endpoint.indexOf('=') : -1;
  const identity = split < 0 ? '' : endpoint.slice(0, split);
  const address = endpoint.slice(split + 1);
  const slash = identity.indexOf('/');
  const match = address.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
  return {
    ip: match?.[1] ?? address, port: match?.[2] ?? '',
    host: slash === -1 ? identity : identity.slice(0, slash), path: slash === -1 ? '' : identity.slice(slash),
  };
}

export function listenerEndpoint(value: string) {
  const decoded = decodeEndpoint('udp', value);
  if (!decoded.port) return;
  return resolverEndpoint('udp', decoded).endpoint;
}

export function validGroup(group: string) {
  return /^[A-Za-z0-9_-]{1,32}$/.test(group);
}

export function resolverIdentity(resolver: Resolver) {
  const decoded = resolverEndpoint(resolver.protocol, decodeEndpoint(resolver.protocol, resolver.endpoint));
  return JSON.stringify([resolver.group, resolver.protocol, decoded.endpoint ?? resolver.endpoint]);
}
