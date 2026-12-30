#!/usr/bin/env python3
"""Check that X28 import drafts only supported DNS directives and no secrets."""

import importlib.util
import io
import sys
import tarfile
from pathlib import Path

source = Path(__file__).with_name('import-x28-smartdns-sidecar.py')
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('x28_import', source)
assert spec and spec.loader
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

files = {
    module.MAIN: '''server 10.185.68.114
server 10.185.68.113
server 1.1.1.1
server 8.8.8.8
server 185.118.15.14
server 185.118.15.15
bind :6053@br-lan
bind :6053@lo
bind-tcp :6053@br-lan
bind-tcp :6053@lo
rr-ttl-min 600
serve-expired yes
cache-persist yes
cache-file /etc/smartdns/smartdns.cache
resolv-file /tmp/resolv.conf.d/resolv.conf.auto
domain-set -name domain-block-list -file /etc/smartdns/domain-block.list
domain-rules /domain-set:domain-block-list/ -address #
conf-file /etc/smartdns/address.conf
conf-file /etc/smartdns/blacklist-ip.conf
conf-file /etc/smartdns/custom.conf
''',
    module.ADDRESS: '# no active rules\n',
    module.BLACKLIST: '# no active rules\n',
    module.BLOCKLIST: '# no active rules\n',
    module.CUSTOM: 'smartdns-ui.password secret-must-not-leak\nplugin /usr/lib/plugin.so\n',
    module.RESOLV: 'nameserver 10.185.68.114\nsearch lan\n',
}
archive = io.BytesIO()
with tarfile.open(fileobj=archive, mode='w') as bundle:
    for name, value in files.items():
        payload = value.encode()
        info = tarfile.TarInfo(name)
        info.size = len(payload)
        bundle.addfile(info, io.BytesIO(payload))
archive.seek(0)
loaded = module.load_archive(archive)
candidate, report = module.convert(loaded)
assert 'secret-must-not-leak' not in candidate
assert candidate.count('upstream ') == 6
assert 'ttl-min 600' in candidate
assert report['api_migrated'] == 0
assert report['stale_approximation'] == 1
with_dns64 = dict(loaded, **{module.MAIN: loaded[module.MAIN] + 'dns64 64:ff9b::/96\n'})
assert 'dns64 64:ff9b::/96\n' in module.convert(with_dns64)[0]
loaded[module.ADDRESS] = 'address /private.example/192.0.2.1\n'
try:
    module.convert(loaded)
except ValueError as error:
    assert 'Active rules' in str(error)
else:
    raise AssertionError('unsupported address rule was accepted')
print('PASS: sidecar-only conversion, upstream dedupe, no secret output, unsupported rule rejection')
