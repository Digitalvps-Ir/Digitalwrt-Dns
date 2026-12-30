#!/usr/bin/env python3
"""Exercise named lists, answer filters, ECS privacy, and invalid settings."""

import socket
import struct
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from policy_integration import query
from tls_integration import answer, free_port


def edns(data, subnet):
    option = struct.pack('!HH', 8, len(subnet)) + subnet
    return data[:11] + b'\x01' + data[12:] + struct.pack('!BHHIH', 0, 41, 1232, 0, len(option)) + option


def serve(sock, stop, seen, octet):
    while not stop.is_set():
        try:
            request, peer = sock.recvfrom(4096)
        except socket.timeout:
            continue
        service = request[13:13 + request[12]].decode()
        seen.append((service, octet, request))
        end = next(i for i, x in enumerate(request[12:], start=12) if not x) + 5
        plain = request[:11] + b'\0' + request[12:end]
        ip = {
            'denied': octet,
            'signed': 20,
            'allow': 23,
            'nx': 24,
        }.get(service, 20)
        payload = bytearray(answer(plain)[:-1] + bytes([ip]))
        if service == 'signed':
            payload[3] |= 0x20
        if request[11] and len(request) >= end + 19:
            payload = edns(payload, request[end + 15:])
        sock.sendto(payload, peer)


def run(command):
    stop = threading.Event()
    seen = []
    with tempfile.TemporaryDirectory(prefix='dwrt-sets-') as tmp, \
            socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as first, \
            socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as second, \
            socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
        threads = []
        process = None
        try:
            for index, server in enumerate((first, second)):
                server.bind(('127.0.0.1', 0))
                server.settimeout(0.1)
                thread = threading.Thread(target=serve, args=(server, stop, seen, 21 + index))
                thread.start()
                threads.append(thread)
            port = free_port()
            client.connect(('127.0.0.1', port))
            client.settimeout(4)
            lists = Path(tmp) / 'domains.txt'
            lists.write_text('.blocked.example # suffix\nexact.example\n')
            ip_rules = Path(tmp) / 'ip.txt'
            ip_rules.write_text('192.0.2.21\n192.0.2.23\n')
            args = [
                '--listen', f'127.0.0.1:{port}',
                '--upstream', f'127.0.0.1:{first.getsockname()[1]}',
                '--upstream', f'127.0.0.1:{second.getsockname()[1]}',
                '--domain-set-block', '@blocked',
                '--domain-set-entry', 'blocked,inline.example',
                '--domain-set', f'blocked,{lists}',
                '--domain-set-entry', 'local,.local-test.example',
                '--domain-set-address', '@local=192.0.2.40',
                '--ip-alias', '192.0.2.20=192.0.2.30',
                '--ip-rule-file', f'deny,{ip_rules}',
                '--ip-allow', '192.0.2.23',
                '--ip-nxdomain', '192.0.2.24',
                '--ip-require', '192.0.2.0/24',
                '--ecs-prefix', '192.0.2.0/24',
            ]
            for bad_rule in [
                    ['--client-group', 'mac:02:00:00:00:00:01=default'],
                    ['--domain-set-block', '@undefined'],
                    ['--ecs-prefix', '198.51.100.1/32'],
                    ['--ip-alias', '192.0.2.20=2001:db8::1']]:
                result = subprocess.run(command + ['--check-config'] + args + bad_rule, capture_output=True)
                assert result.returncode != 0, bad_rule

            process = subprocess.Popen(command + args, stderr=subprocess.PIPE)
            assert b'listening' in process.stderr.readline()

            def get(name, subnet=None):
                packet = query(name)
                client.send(packet if subnet is None else edns(packet, subnet))
                return client.recv(4096)

            for domain in ('a.blocked.example', 'exact.example', 'INLINE.example'):
                assert get(domain)[3] & 15 == 3, domain
            assert get('a.local-test.example')[-1] == 40
            assert get('a.exact.example')[-1] == 30
            assert get('denied.example')[-1] == 22
            assert get('denied.example')[-1] == 22
            assert {upstream for name, upstream, _ in seen if name == 'denied'} == {21, 22}
            assert get('allow.example')[-1] == 23
            assert get('nx.example')[3] & 15 == 3
            assert get('signed.example')[3] & 15 == 2

            assert get('scope.example')[-1] == 30
            assert get('scope.example')[-1] == 30
            scoped = [request for name, _, request in seen if name == 'scope']
            assert len(scoped) == 2 and scoped[0].endswith(b'\0\x08\0\x07\0\x01\x18\0\xc0\0\x02')
            returned = get('privacy.example', b'\0\x01\x18\0\xc6\x33\x64')
            actual = next(request for name, _, request in seen if name == 'privacy')
            assert actual.endswith(b'\0\0') and actual[11] == 1
            assert returned[3] & 15 == 0 and returned.endswith(b'\0\0')
            assert get('malformed.example', b'\0\x01\x19\0\xc6\x33\x64\x01')[3] & 15 == 1
            assert not any(name == 'malformed' for name, _, _ in seen)
        finally:
            stop.set()
            if process and process.poll() is None:
                process.terminate()
                process.wait(timeout=5)
            for thread in threads:
                thread.join(timeout=2)
    print('PASS: indexed lists, allow/deny and retry, signed alias rejection, ECS framing, privacy and cache isolation')


if __name__ == '__main__':
    run(sys.argv[1:])
