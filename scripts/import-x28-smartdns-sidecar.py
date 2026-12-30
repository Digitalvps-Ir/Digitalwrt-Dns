#!/usr/bin/env python3
"""Read an X28 config tar stream and draft a secret-free sidecar engine config.

This never changes the router. It fails on unknown DNS directives and does not
attempt production cutover or API credential migration.
"""

import argparse
import ipaddress
import os
import shlex
import sys
import tarfile
from pathlib import Path

MAIN = 'var/etc/smartdns/smartdns.conf'
ADDRESS = 'etc/smartdns/address.conf'
BLACKLIST = 'etc/smartdns/blacklist-ip.conf'
CUSTOM = 'etc/smartdns/custom.conf'
BLOCKLIST = 'etc/smartdns/domain-block.list'
RESOLV = 'tmp/resolv.conf.d/resolv.conf.auto'
EXPECTED = {MAIN, ADDRESS, BLACKLIST, CUSTOM, BLOCKLIST, RESOLV}
IGNORED = {'audit-num', 'audit-size', 'log-level', 'log-num', 'log-size',
           'cache-file', 'cache-persist', 'dnsmasq-lease-file', 'resolv-file'}
CUSTOM_ONLY = {'bind-cert-file', 'bind-cert-key-file', 'data-dir', 'plugin'}


def load_archive(stream) -> dict[str, str]:
    files = {}
    with tarfile.open(fileobj=stream, mode='r|*') as archive:
        for member in archive:
            name = member.name
            while name.startswith('./'):
                name = name[2:]
            if name.startswith('/') or '..' in Path(name).parts:
                raise ValueError('Unsafe archive member path')
            if name not in EXPECTED or name in files or not member.isfile() or member.size > 131072:
                raise ValueError(f'Unexpected archive member: {name}')
            opened = archive.extractfile(member)
            assert opened is not None
            files[name] = opened.read().decode('utf-8')
    if set(files) != EXPECTED:
        raise ValueError('Missing expected config files')
    return files


def directives(contents: str):
    for number, line in enumerate(contents.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        # SmartDNS treats '#' in a domain rule as a value, so do not strip it.
        words = shlex.split(line, comments=False)
        if words:
            yield number, words


def parse_address(value: str) -> str:
    address = ipaddress.ip_address(value)
    return f'[{address}]:53' if address.version == 6 else f'{address}:53'


def convert(files: dict[str, str]) -> tuple[str, dict[str, int]]:
    for name in (ADDRESS, BLACKLIST, BLOCKLIST):
        if list(directives(files[name])):
            raise ValueError(f'Active rules in {name} need manual migration')
    for number, line in enumerate(files[CUSTOM].splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key = line.split(maxsplit=1)[0]
        if key not in CUSTOM_ONLY and not key.startswith('smartdns-ui.'):
            raise ValueError(f'Unsupported custom directive at line {number}: {key}')

    upstreams = []
    binds = set()
    ttl = None
    stale = False
    dns64 = None
    include_paths = set()
    domain_set = False
    domain_rule = False
    resolv_path = None
    for number, words in directives(files[MAIN]):
        key, args = words[0], words[1:]
        if key == 'server':
            if len(args) != 1:
                raise ValueError(f'Unsupported server flags at line {number}')
            upstreams.append(parse_address(args[0]))
        elif key in ('bind', 'bind-tcp'):
            if len(args) != 1 or args[0] not in (':6053@br-lan', ':6053@lo'):
                raise ValueError(f'Unsupported bind at line {number}')
            binds.add((key, args[0]))
        elif key == 'rr-ttl-min':
            if len(args) != 1 or not args[0].isdigit() or int(args[0]) > 3600:
                raise ValueError(f'Invalid TTL floor at line {number}')
            ttl = int(args[0])
        elif key == 'serve-expired':
            if args not in (['yes'], ['no']):
                raise ValueError(f'Invalid serve-expired at line {number}')
            stale = args == ['yes']
        elif key == 'dns64':
            if dns64 is not None or len(args) != 1 or '/' not in args[0]:
                raise ValueError(f'Expected one explicit DNS64 prefix at line {number}')
            dns64 = ipaddress.IPv6Network(args[0], strict=True)
            if dns64.prefixlen not in (32, 40, 48, 56, 64, 96) or dns64.network_address.packed[8]:
                raise ValueError(f'Unsupported DNS64 prefix at line {number}')
        elif key == 'conf-file':
            if len(args) != 1:
                raise ValueError(f'Unsupported include at line {number}')
            include_paths.add(args[0].lstrip('/'))
        elif key == 'domain-set':
            if args != ['-name', 'domain-block-list', '-file', '/etc/smartdns/domain-block.list']:
                raise ValueError(f'Unsupported domain set at line {number}')
            domain_set = True
        elif key == 'domain-rules':
            if args != ['/domain-set:domain-block-list/', '-address', '#']:
                raise ValueError(f'Unsupported domain rule at line {number}')
            domain_rule = True
        elif key == 'resolv-file':
            if len(args) != 1 or args[0].lstrip('/') != RESOLV:
                raise ValueError(f'Unsupported resolv-file at line {number}')
            resolv_path = RESOLV
        elif key in IGNORED:
            if not args:
                raise ValueError(f'Missing value at line {number}: {key}')
        else:
            raise ValueError(f'Unsupported DNS directive at line {number}: {key}')
    if include_paths != {ADDRESS, BLACKLIST, CUSTOM} or domain_set != domain_rule:
        raise ValueError('Include or domain rule inventory differs from the accepted X28 profile')
    if binds != {(kind, addr) for kind in ('bind', 'bind-tcp')
                 for addr in (':6053@br-lan', ':6053@lo')}:
        raise ValueError('Bind inventory differs from the accepted X28 profile')
    if resolv_path:
        for number, words in directives(files[RESOLV]):
            if words[0] == 'nameserver' and len(words) == 2:
                upstreams.append(parse_address(words[1]))
            elif words[0] not in ('search', 'domain', 'options'):
                raise ValueError(f'Unsupported resolv-file line {number}')
    upstreams = list(dict.fromkeys(upstreams))
    if not upstreams:
        raise ValueError('No numeric upstreams found')
    lines = ['# Generated X28 sidecar candidate. Never use as production config without acceptance.',
             'listen 127.0.0.1:15353', 'control-listen 127.0.0.1:16081']
    lines.extend(f'upstream {upstream}' for upstream in upstreams)
    lines.extend(['workers 2', 'cache-entries 256', 'timeout-ms 3000',
                  'retry-servfail yes'])
    if ttl is not None:
        lines.append(f'ttl-min {ttl}')
    if stale:
        lines.append('serve-stale-seconds 3600')
    if dns64 is not None:
        lines.append(f'dns64 {dns64}')
    report = {'upstreams': len(upstreams), 'ttl_min': ttl or 0,
              'stale_approximation': int(stale), 'active_local_rules': 0,
              'api_migrated': 0}
    return '\n'.join(lines) + '\n', report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    files = load_archive(sys.stdin.buffer)
    config, report = convert(files)
    target = args.output.resolve()
    if target.exists():
        raise SystemExit('Refusing to overwrite an existing candidate')
    descriptor = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
        output.write(config)
    print(f'Wrote sidecar candidate: {target}')
    print('Summary:', report)
    print('Production cutover blocked: API, expired refresh, bind parity and matched load remain')


if __name__ == '__main__':
    main()
