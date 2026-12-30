#!/usr/bin/env python3
"""Exercise routing, audit persistence and LAN multicast DNS."""

import http.client
import json
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from tls_integration import answer, free_port


def query(name):
    labels = b''.join(bytes([len(label)]) + label.encode('ascii') for label in name.split('.'))
    return struct.pack('!HHHHHH', 42, 0x100, 1, 0, 0, 0) + labels + b'\0\0\1\0\1'


def serve(sock, stop, last_octet):
    while not stop.is_set():
        try:
            request, peer = sock.recvfrom(4096)
        except socket.timeout:
            continue
        sock.sendto(answer(request)[:-1] + bytes([last_octet]), peer)


def ask(port, peer, domain):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
        client.bind((peer, 0))
        client.settimeout(4)
        client.sendto(query(domain), ('127.0.0.1', port))
        return client.recv(4096)


def get(port, endpoint):
    control = http.client.HTTPConnection('127.0.0.1', port, timeout=4)
    try:
        control.request('GET', endpoint)
        response = control.getresponse()
        assert response.status == 200
        return json.load(response)
    finally:
        control.close()


def run(command):
    stop = threading.Event()
    with tempfile.TemporaryDirectory(prefix='dwrt-policy-') as tmp, \
         socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as default, \
         socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as office, \
         socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as mdns:
        threads = []
        child = None
        try:
            for index, sock in enumerate((default, office)):
                sock.bind(('127.0.0.1', 0))
                sock.settimeout(0.1)
                thread = threading.Thread(target=serve, args=(sock, stop, 10 + index))
                thread.start()
                threads.append(thread)
            mdns.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            mdns.bind(('', 5353))
            mdns.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                            socket.inet_aton('224.0.0.251') + socket.inet_aton('127.0.0.1'))
            mdns.settimeout(0.1)
            thread = threading.Thread(target=serve, args=(mdns, stop, 12))
            thread.start()
            threads.append(thread)
            port, control = free_port(), free_port()
            audit = Path(tmp) / 'audit.ndjson'
            args = command + [
                '--listen', f'127.0.0.1:{port}', '--control-listen', f'127.0.0.1:{control}',
                '--upstream', f'127.0.0.1:{default.getsockname()[1]}',
                '--group-upstream', f'office,udp,127.0.0.1:{office.getsockname()[1]}',
                '--domain-group', '.internal.example=office',
                '--client-group', '127.0.0.2/32=office',
                '--client-block', '127.0.0.2=.deny.example',
                '--audit-file', str(audit), '--mdns-interface', '127.0.0.1,127.0.0.0/8',
            ]

            def start():
                process = subprocess.Popen(args, stderr=subprocess.PIPE)
                banner = process.stderr.readline()
                if b'listening' not in banner:
                    process.wait(timeout=5)
                    raise AssertionError(banner)
                return process

            child = start()
            for peer, host, ip in [('127.0.0.1', 'cache.example', 10),
                                   ('127.0.0.2', 'cache.example', 11),
                                   ('127.0.0.1', 'beta.internal.example', 11),
                                   ('127.0.0.1', 'cache.example', 10),
                                   ('127.0.0.1', 'host.local', 12)]:
                reply = ask(port, peer, host)
                assert reply[3] & 15 == 0 and reply.endswith(bytes([192, 0, 2, ip])), (host, reply.hex())
                if host.endswith('.local'):
                    assert struct.unpack_from('!I', reply, len(reply) - 10)[0] == 10
            assert ask(port, '127.0.0.2', 'ads.deny.example')[3] & 15 == 3
            assert ask(port, '127.0.0.1', 'ads.deny.example')[-1] == 10
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                rows = get(control, '/v1/audit')['entries']
                if len(rows) == 7:
                    break
                time.sleep(0.04)
            assert len(rows) == 7
            assert all(row['domain'] is None for row in rows)
            assert any(row['client'] == '127.0.0.2' and row['group'] == 'office' and row['rcode'] == 3 for row in rows)
            assert audit.stat().st_mode & 0o777 == 0o600
            assert [item['group'] for item in get(control, '/v1/upstreams')['upstreams']] == ['default', 'office']
            child.terminate()
            child.wait(timeout=5)
            child = start()
            assert get(control, '/v1/audit')['entries'] == rows
        finally:
            stop.set()
            if child is not None and child.poll() is None:
                child.terminate()
                child.wait(timeout=5)
            for thread in threads:
                thread.join(timeout=2)
    print('PASS: client and suffix routing, cache isolation, block scope, mDNS address and TTL, persistent redacted audit')


def run_retention(command):
    with tempfile.TemporaryDirectory(prefix='dwrt-audit-retention-') as tmp:
        audit = Path(tmp) / 'audit.ndjson'
        port, control = free_port(), free_port()
        arguments = [
            '--listen', f'127.0.0.1:{port}', '--control-listen', f'127.0.0.1:{control}',
            '--upstream', '127.0.0.1:9', '--address', 'audit.example=192.0.2.42',
            '--audit-file', str(audit), '--audit-names', 'yes',
            '--audit-file-limit-kib', '16', '--audit-archives', '2',
        ]
        conflict = subprocess.run(command + ['--check-config'] + arguments + [
            '--cache-file', str(audit.with_suffix('.ndjson.2')),
        ], capture_output=True, timeout=3)
        assert conflict.returncode == 1 and b'audit and resolver cache' in conflict.stderr
        process = subprocess.Popen(command + arguments, stderr=subprocess.PIPE)
        try:
            assert b'listening' in process.stderr.readline()
            for _ in range(550):
                assert ask(port, '127.0.0.1', 'audit.example')[-1] == 42
            deadline = time.monotonic() + 3
            first, second = (Path(f'{audit}.{index}') for index in (1, 2))
            while not second.is_file() and time.monotonic() < deadline:
                time.sleep(0.02)
            assert first.is_file() and second.is_file()
            stats = get(control, '/v1/audit')
            assert stats['file_limit_kib'] == 16 and stats['archives'] == 2
            assert stats['errors'] == 0 and stats['entries'][0]['domain'] == 'audit.example'
            assert not Path(f'{audit}.3').exists()
            for path in (audit, first, second):
                assert 0 < path.stat().st_size <= 16 * 1024
                assert path.stat().st_mode & 0o777 == 0o600
        finally:
            process.terminate()
            process.wait(timeout=5)
    print('PASS: configurable audit cap, two private archives and configuration collision validation')


if __name__ == '__main__':
    run(sys.argv[1:])
    run_retention(sys.argv[1:])
