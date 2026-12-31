import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeEndpoint, editResolvers, encodeResolver, parseHttpsResolverUrl, readResolvers, resolverEndpoint, resolverIdentity } from './upstream-config.ts';

test('managed edits preserve other directives and resolver order', () => {
  const config = '# primary\nupstream 1.1.1.1:53\ncache-entries 4096\ngroup-upstream Site,doh,dns.example/dns-query=192.0.2.53:443\nupstream 8.8.8.8:53\n';
  const [first, grouped, last] = readResolvers(config);
  const updated = editResolvers(config, new Map([
    [last.line, encodeResolver(first)],
    [first.line, encodeResolver(last)],
    [grouped.line, ''],
  ]), [{ protocol: 'dot', group: 'Site', endpoint: 'dns.example=192.0.2.53:853' }]);
  assert.equal(updated, '# primary\nupstream 8.8.8.8:53\ncache-entries 4096\nupstream 1.1.1.1:53\ngroup-upstream Site,dot,dns.example=192.0.2.53:853\n');
});

test('custom endpoints preserve protocol identity and canonicalize IPv6', () => {
  const input = { ip: '2001:0db8::53', port: '', host: 'DoH.Example', path: '' };
  assert.deepEqual(resolverEndpoint('doh', input), { endpoint: 'doh.example/dns-query=[2001:db8::53]:443' });
  assert.deepEqual(resolverEndpoint('doq', input), { endpoint: 'doh.example=[2001:db8::53]:853' });
  assert.deepEqual(resolverEndpoint('udp', { ...input, ip: '0x7f000001' }), { error: 'ip' });
  assert.deepEqual(resolverEndpoint('tcp', { ...input, port: '0' }), { error: 'port' });
  assert.deepEqual(resolverEndpoint('doh3', { ...input, path: '/dns#fragment' }), { error: 'path' });
  const a = { group: 'default', protocol: 'doh', endpoint: 'doh.example/dns-query=[2001:db8::53]:443' };
  const b = { ...a, endpoint: 'DoH.Example/dns-query=[2001:0db8:0::53]:443' };
  assert.equal(resolverIdentity(a), resolverIdentity(b));
  assert.deepEqual(decodeEndpoint('doh', a.endpoint), { ip: '[2001:db8::53]', port: '443', host: 'doh.example', path: '/dns-query' });
});


test('pasting a secure DNS URL fills identity and preserves a custom port', () => {
  assert.deepEqual(parseHttpsResolverUrl('https://dns.example:8443/dns-query'), {
    host: 'dns.example', path: '/dns-query', port: '8443',
  });
  assert.equal(parseHttpsResolverUrl('http://dns.example/dns-query'), undefined);
  assert.equal(parseHttpsResolverUrl('https://dns.example/dns-query?token=example'), undefined);
  assert.equal(parseHttpsResolverUrl('https://user@dns.example/dns-query'), undefined);
});
