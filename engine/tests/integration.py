#!/usr/bin/env python3
"""Local UDP/TCP upstream fixture; no public DNS or router changes."""
import select
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import http.client
import json
from pathlib import Path


def query(identity: int, name: str = 'example.com', edns: bool = False, dnssec: bool = False) -> bytes:
    qname = b''.join(bytes([len(label)]) + label.encode('ascii') for label in name.split('.')) + b'\x00'
    additional = b'\x00\x00\x29\x10\x00\x00\x00' + (b'\x80' if dnssec else b'\x00') + b'\x00\x00\x00' if edns else b''
    return struct.pack('!HHHHHH', identity, 0x0100, 1, 0, 0, int(edns)) + qname + b'\x00\x01\x00\x01' + additional


def response(request: bytes) -> bytes:
    at = 12
    labels = []
    while request[at]:
        labels.append(request[at + 1:at + 1 + request[at]].decode('ascii'))
        at += request[at] + 1
    at += 5
    name = '.'.join(labels)
    has_edns = struct.unpack_from('!H', request, 10)[0] == 1
    negative = name in ('missing.example', 'empty.example', 'no-soa.example')
    nxdomain = name != 'empty.example'
    header = request[:2] + struct.pack('!HHHHH', 0x8183 if negative and nxdomain else 0x8180,
                                       1, 0 if negative else 1,
                                       1 if negative and name != 'no-soa.example' else 0,
                                       int(has_edns))
    answer = b'' if negative else (b'\xc0\x0c\x00\x01\x00\x01' + struct.pack('!I', 1 if name == 'short.example' else 20) + b'\x00\x04\xc0\x00\x02\x01')
    soa_data = b'\x02ns\xc0\x0c\x05admin\xc0\x0c' + b''.join(struct.pack('!I', n) for n in (1, 2, 3, 4, 60))
    soa = b'\xc0\x0c\x00\x06\x00\x01' + struct.pack('!IH', 300, len(soa_data)) + soa_data
    opt = b'\x00\x00\x29\x10\x00\x00\x00\x00\x00\x00\x00' if has_edns else b''
    return header + request[12:at] + answer + (soa if negative and name != 'no-soa.example' else b'') + opt


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def serve_upstream(port: int, stop: threading.Event, counts: dict) -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(('127.0.0.1', port))
        sock.settimeout(0.1)
        while not stop.is_set():
            try:
                data, peer = sock.recvfrom(4096)
            except socket.timeout:
                continue
            counts['udp'] += 1
            if b'\x07missing' in data:
                counts['missing'] = counts.get('missing', 0) + 1
            if b'\x05empty' in data:
                counts['empty'] = counts.get('empty', 0) + 1
            if b'\x06no-soa' in data:
                counts['no-soa'] = counts.get('no-soa', 0) + 1
            sock.sendto(response(data), peer)


def serve_failure(port: int, stop: threading.Event, counts: dict) -> None:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(('127.0.0.1', port))
        sock.settimeout(0.1)
        while not stop.is_set():
            try:
                data, peer = sock.recvfrom(4096)
            except socket.timeout:
                continue
            counts['servfail'] += 1
            question = data[12:]
            sock.sendto(data[:2] + struct.pack('!HHHHH', 0x8182, 1, 0, 0, 0) + question, peer)


def run(command: list[str]) -> None:
    upstream = free_port()
    unavailable = free_port()
    listen = free_port()
    stop = threading.Event()
    counts = {'udp': 0}
    thread = threading.Thread(target=serve_upstream, args=(upstream, stop, counts), daemon=True)
    thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--upstream', f'127.0.0.1:{unavailable}',
                                '--upstream', f'127.0.0.1:{upstream}', '--workers', '2',
                                '--address', 'local.digitalwrt=192.0.2.7',
                                '--block', 'blocked.digitalwrt',
                                '--timeout-ms', '200'], stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.3)
        assert process.poll() is None, 'engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in (0x1234, 0x5678):
                client.sendto(query(identity), ('127.0.0.1', listen))
                answer = client.recvfrom(4096)[0]
                assert answer[:2] == struct.pack('!H', identity)
                assert answer[-4:] == b'\xc0\x00\x02\x01'
            assert counts['udp'] == 1, 'warm repeat was not cached'
            for identity in (0x2345, 0x6789):
                client.sendto(query(identity, edns=True), ('127.0.0.1', listen))
                answer = client.recvfrom(4096)[0]
                assert answer[:2] == struct.pack('!H', identity)
                assert answer[11] == 1 and answer[-11:] == b'\x00\x00\x29\x10\x00\x00\x00\x00\x00\x00\x00'
            assert counts['udp'] == 2, 'basic EDNS warm repeat was not cached'
            for identity in (0x3456, 0x789a):
                client.sendto(query(identity, edns=True, dnssec=True), ('127.0.0.1', listen))
                client.recvfrom(4096)
            assert counts['udp'] == 4, 'DNSSEC query must bypass basic cache'
            client.sendto(query(0x4101, 'missing.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][3] & 15 == 3
            other_type = bytearray(query(0x4102, 'missing.example'))
            other_type[-3] = 28
            client.sendto(other_type, ('127.0.0.1', listen))
            negative_reply = client.recvfrom(4096)[0]
            assert negative_reply[3] & 15 == 3 and negative_reply[len(other_type)-3] == 28
            assert counts['missing'] == 1, 'NXDOMAIN must cache across question types'
            time.sleep(1.1)
            client.sendto(query(0x4103, 'missing.example'), ('127.0.0.1', listen))
            negative_reply = client.recvfrom(4096)[0]
            soa_ttl = struct.unpack_from('!I', negative_reply, len(query(0, 'missing.example')) + 6)[0]
            assert 0 < soa_ttl < 60 and counts['missing'] == 1, 'negative cache TTL did not count down'
            for identity in (0x4201, 0x4202):
                client.sendto(query(identity, 'empty.example'), ('127.0.0.1', listen))
                empty_reply = client.recvfrom(4096)[0]
                assert empty_reply[3] & 15 == 0 and empty_reply[7] == 0
            assert counts['empty'] == 1, 'NODATA should cache by question type'
            for identity in (0x4301, 0x4302):
                client.sendto(query(identity, 'no-soa.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 3
            assert counts['no-soa'] == 2, 'negative response without SOA must bypass cache'
            client.sendto(b'bad', ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][3] & 15 == 1, 'malformed query not rejected'
            client.sendto(query(0x4444, 'local.digitalwrt'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x07', 'address rule failed'
            client.sendto(query(0x5555, 'blocked.digitalwrt'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][3] & 15 == 3, 'block rule failed'
        with socket.create_connection(('127.0.0.1', listen), timeout=1) as client:
            client.settimeout(1)
            data = query(0x9abc)
            client.sendall(struct.pack('!H', len(data)) + data)
            size = struct.unpack('!H', client.recv(2))[0]
            answer = client.recv(size)
            assert answer[:2] == b'\x9a\xbc' and answer[-4:] == b'\xc0\x00\x02\x01'
        print('PASS: UDP failover, IDs, positive/negative cache, EDNS, DNSSEC bypass, FORMERR, local rules, TCP')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)


def run_pending_datagrams(command: list[str]) -> None:
    listen = ('127.0.0.1', free_port())
    with (socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as upstream,
          socket.socket(socket.AF_INET, socket.SOCK_STREAM) as tcp_upstream,
          socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client):
        upstream.bind(('127.0.0.1', 0))
        tcp_upstream.bind(upstream.getsockname())
        tcp_upstream.listen()
        for sock in (upstream, tcp_upstream, client):
            sock.settimeout(2)
        process = subprocess.Popen(command + [
            '--listen', f'{listen[0]}:{listen[1]}',
            '--upstream', f'127.0.0.1:{upstream.getsockname()[1]}',
            '--workers', '1', '--timeout-ms', '3000',
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.15)
            assert process.poll() is None
            client.sendto(query(101, 'cached.example'), listen)
            request, resolver = upstream.recvfrom(4096)
            upstream.sendto(response(request), resolver)
            assert client.recv(4096)[:2] == struct.pack('!H', 101)

            client.sendto(query(102, 'pending.example'), listen)
            pending, resolver = upstream.recvfrom(4096)
            client.sendto(query(103, 'cached.example'), listen)
            cached = client.recv(4096)
            assert cached[:2] == struct.pack('!H', 103) and cached[-4:] == b'\xc0\x00\x02\x01'

            truncated = bytearray(pending)
            truncated[2:4] = b'\x83\x80'
            upstream.sendto(truncated, resolver)
            connection, _ = tcp_upstream.accept()
            with connection, connection.makefile('rb') as incoming:
                size = struct.unpack('!H', incoming.read(2))[0]
                frame = incoming.read(size)
                assert frame[2:] == pending[2:]
                reply = response(frame)
                connection.sendall(struct.pack('!H', len(reply)) + reply)
            result = client.recv(4096)
            assert result[:2] == struct.pack('!H', 102) and result[-4:] == b'\xc0\x00\x02\x01'
        finally:
            process.terminate()
            process.wait(timeout=2)
    print('PASS: UDP cache hits while the only upstream slot is busy and TCP fallback on TC')


def run_servfail_retry(command: list[str]) -> None:
    failing = free_port()
    healthy = free_port()
    listen = free_port()
    control = free_port()
    stop = threading.Event()
    failures = {'servfail': 0}
    successes = {'udp': 0}
    threads = [threading.Thread(target=serve_failure, args=(failing, stop, failures), daemon=True),
               threading.Thread(target=serve_upstream, args=(healthy, stop, successes), daemon=True)]
    for thread in threads:
        thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--control-listen', f'127.0.0.1:{control}',
                                '--upstream', f'127.0.0.1:{failing}',
                                '--upstream', f'127.0.0.1:{healthy}',
                                '--retry-servfail', 'yes', '--timeout-ms', '200'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'retry engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(2)
            client.sendto(query(0x6001, 'retry.example'), ('127.0.0.1', listen))
            answer = client.recvfrom(4096)[0]
            assert answer[3] & 15 == 0 and answer[-4:] == b'\xc0\x00\x02\x01'
            assert failures['servfail'] == 1 and successes['udp'] == 1
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/upstreams')
        status = connection.getresponse()
        servers = json.loads(status.read())['upstreams']
        connection.close()
        assert status.status == 200 and servers[0]['last_error'] == 'servfail'
        assert servers[1]['last_error'] == 'none'
        print('PASS: SERVFAIL retry reaches healthy upstream')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        for thread in threads:
            thread.join(timeout=1)


def run_stale_fallback(command: list[str]) -> None:
    upstream = free_port()
    listen = free_port()
    stop = threading.Event()
    counts = {'udp': 0}
    thread = threading.Thread(target=serve_upstream, args=(upstream, stop, counts), daemon=True)
    thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--upstream', f'127.0.0.1:{upstream}', '--timeout-ms', '200',
                                '--ttl-min', '2', '--serve-stale-seconds', '5'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'stale engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            client.sendto(query(0x7001, 'short.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            time.sleep(1.1)
            client.sendto(query(0x7002, 'short.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            assert counts['udp'] == 1, 'TTL floor should retain response for 2 seconds'
            stop.set()
            thread.join(timeout=1)
            time.sleep(1.1)
            client.sendto(query(0x7003, 'short.example'), ('127.0.0.1', listen))
            answer = client.recvfrom(4096)[0]
            assert answer[-4:] == b'\xc0\x00\x02\x01', 'stale fallback lost the answer'
            ttl = struct.unpack_from('!I', answer, len(query(0, 'short.example')) + 6)[0]
            assert ttl == 3, 'stale reply must use short client TTL'
        print('PASS: TTL floor and bounded stale fallback after upstream failure')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)


def run_stale_refresh(command: list[str]) -> None:
    upstream = free_port()
    listen = free_port()
    stop = threading.Event()
    counts = {'udp': 0}

    def serve() -> None:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(('127.0.0.1', upstream))
            sock.settimeout(0.1)
            while not stop.is_set():
                try:
                    data, peer = sock.recvfrom(4096)
                except socket.timeout:
                    continue
                counts['udp'] += 1
                if counts['udp'] > 1:
                    time.sleep(0.3)
                answer = response(data)
                if counts['udp'] > 1:
                    answer = answer[:-1] + b'\x02'
                sock.sendto(answer, peer)

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--upstream', f'127.0.0.1:{upstream}', '--timeout-ms', '800',
                                '--serve-stale-seconds', '5', '--stale-refresh', 'yes'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'refresh engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            client.sendto(query(0x7101, 'short.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            time.sleep(1.1)
            for identity in (0x7102, 0x7103, 0x7104):
                started = time.monotonic()
                client.sendto(query(identity, 'short.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
                assert time.monotonic() - started < 0.2, 'stale response waited for refresh'
            time.sleep(0.5)
            client.sendto(query(0x7105, 'short.example'), ('127.0.0.1', listen))
            refreshed = client.recvfrom(4096)[0]
            assert refreshed[-4:] == b'\xc0\x00\x02\x02', (counts, refreshed[-4:])
            assert counts['udp'] == 2, 'refresh was not coalesced'
        print('PASS: bounded single-flight stale refresh replaces cached answer')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)


def run_multiple_listeners(command: list[str]) -> None:
    primary = free_port()
    extra = free_port()
    upstream = free_port()
    args = command + ['--listen', f'127.0.0.1:{primary}',
                      '--listen-extra', f'127.0.0.1:{extra}',
                      '--upstream', f'127.0.0.1:{upstream}',
                      '--address', 'local.multi=192.0.2.19']
    process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.3)
        assert process.poll() is None, 'multi-listen engine failed to start'
        for port in (primary, extra):
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0x7201, 'local.multi'), ('127.0.0.1', port))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x13'
            with socket.create_connection(('127.0.0.1', port), timeout=1) as client:
                client.settimeout(1)
                data = query(0x7202, 'local.multi')
                client.sendall(struct.pack('!H', len(data)) + data)
                size = struct.unpack('!H', client.recv(2))[0]
                assert client.recv(size)[-4:] == b'\xc0\x00\x02\x13'
    finally:
        process.terminate()
        process.wait(timeout=2)
    duplicate = subprocess.run(args + ['--listen-extra', f'127.0.0.1:{extra}'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
    assert duplicate.returncode != 0, 'duplicate listener was accepted'
    print('PASS: independent UDP/TCP answers on primary and extra listeners')


def run_listener_profiles(command: list[str]) -> None:
    primary, office, pinned_default, unavailable = (free_port() for _ in range(4))
    default_upstream, office_upstream, failed_upstream = (free_port() for _ in range(3))
    stop = threading.Event()
    counts = {default_upstream: 0, office_upstream: 0, failed_upstream: 0}
    ready = threading.Event()

    def reply(port, request):
        counts[port] += 1
        if port == failed_upstream:
            return request[:2] + struct.pack('!HHHHH', 0x8182, 1, 0, 0, 0) + request[12:]
        return response(request)[:-1] + bytes([17 if port == office_upstream else 1])

    def serve():
        from contextlib import ExitStack
        with ExitStack() as stack:
            endpoints = {}
            for port in counts:
                for kind in (socket.SOCK_DGRAM, socket.SOCK_STREAM):
                    sock = stack.enter_context(socket.socket(socket.AF_INET, kind))
                    sock.bind(('127.0.0.1', port))
                    if kind == socket.SOCK_STREAM:
                        sock.listen()
                    endpoints[sock] = (port, kind)
            ready.set()
            while not stop.is_set():
                for sock in select.select(endpoints, [], [], 0.1)[0]:
                    port, kind = endpoints[sock]
                    if kind == socket.SOCK_DGRAM:
                        request, peer = sock.recvfrom(4096)
                        sock.sendto(reply(port, request), peer)
                    else:
                        client, _ = sock.accept()
                        with client, client.makefile('rb') as request:
                            client.settimeout(1)
                            size = struct.unpack('!H', request.read(2))[0]
                            answer = reply(port, request.read(size))
                            client.sendall(struct.pack('!H', len(answer)) + answer)

    def udp(port, name, peer='127.0.0.1'):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.bind((peer, 0))
            client.settimeout(2)
            client.sendto(query(0x7300, name), ('127.0.0.1', port))
            return client.recv(4096)

    def tcp(port, name):
        with socket.create_connection(('127.0.0.1', port), timeout=2) as client:
            request = query(0x7301, name)
            client.sendall(struct.pack('!H', len(request)) + request)
            with client.makefile('rb') as reply:
                return reply.read(struct.unpack('!H', reply.read(2))[0])

    worker = threading.Thread(target=serve, daemon=True)
    args = [
        '--listen', f'127.0.0.1:{primary}',
        '--listen-profile', f'127.0.0.1:{office},office',
        '--listen-profile', f'127.0.0.1:{pinned_default},default',
        '--listen-profile', f'127.0.0.1:{unavailable},unavailable',
        '--upstream', f'127.0.0.1:{default_upstream}',
        '--group-upstream', f'office,udp,127.0.0.1:{office_upstream}',
        '--group-upstream', f'unavailable,udp,127.0.0.1:{failed_upstream}',
        '--client-group', '127.0.0.2/32=office',
        '--domain-group', '.policy.example=unavailable',
        '--client-block', '127.0.0.2=.deny.example',
        '--address', 'local.example=192.0.2.19',
        '--retry-servfail', 'yes',
        '--timeout-ms', '500',
    ]
    for more, expected in [
        (['--listen-profile', f'127.0.0.1:{free_port()},missing'], 'unknown upstream group'),
        (['--listen-extra', f'127.0.0.1:{office}'], 'duplicate DNS listener address'),
        (['--listen-profile', '127.0.0.1:0,office'], 'invalid listener profile address'),
    ]:
        result = subprocess.run(command + ['--check-config'] + args + more,
                                capture_output=True, text=True, timeout=4)
        assert result.returncode and expected in result.stderr, result.stderr

    worker.start()
    assert ready.wait(2), 'test upstreams failed to bind'
    process = subprocess.Popen(command + args, stderr=subprocess.PIPE)
    try:
        assert b'listening' in process.stderr.readline()
        assert udp(primary, 'shared.example')[-4:] == b'\xc0\x00\x02\x01'
        assert udp(office, 'shared.example')[-4:] == b'\xc0\x00\x02\x11'
        assert tcp(office, 'shared.example')[-4:] == b'\xc0\x00\x02\x11'
        assert tcp(primary, 'shared.example')[-4:] == b'\xc0\x00\x02\x01'
        assert counts[default_upstream] == 1, 'profile contaminated or bypassed the primary cache'
        assert udp(pinned_default, 'shared.example', '127.0.0.2')[-1] == 1
        assert tcp(pinned_default, 'shared.example')[-1] == 1
        assert counts[default_upstream] == 3, 'pinned default must bypass the shared cache'
        assert udp(primary, 'test.policy.example')[3] & 15 == 2
        assert udp(office, 'test.policy.example')[-4:] == b'\xc0\x00\x02\x11'
        assert tcp(unavailable, 'shared.example')[3] & 15 == 2
        assert counts[default_upstream] == 3 and counts[failed_upstream] == 2, 'profile fell back to the default group'
        assert udp(office, 'blocked.deny.example', '127.0.0.2')[3] & 15 == 3
        assert tcp(office, 'local.example')[-4:] == b'\xc0\x00\x02\x13'
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        worker.join(timeout=1)
    print('PASS: listener profiles pin UDP/TCP routing, isolate the cache, and preserve local policy')


def run_config_file(command: list[str]) -> None:
    listen = free_port()
    upstream = free_port()
    with tempfile.TemporaryDirectory(prefix='dwrt-engine-config-') as folder:
        root = Path(folder)
        (root / 'blocked.txt').write_text('# comment\nblocked-from-file.example\n')
        (root / 'hosts').write_text('192.0.2.10 host-from-file.example alias-from-file.example # local\n'
                                    '2001:db8::10 host-from-file.example\n')
        config = root / 'engine.conf'
        config.write_text(f'listen 127.0.0.1:{listen}\nupstream 127.0.0.1:{upstream}\n'
                          'workers 1\nblock-file blocked.txt\nhosts-file hosts\n'
                          'address local-from-file.example=192.0.2.9\n'
                          'cname nickname.example=host-from-file.example\n')
        process = subprocess.Popen(command + ['--config', str(config)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.15)
            assert process.poll() is None, 'config engine failed to start'
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0x8001, 'blocked-from-file.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 3
                client.sendto(query(0x8002, 'local-from-file.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x09'
                client.sendto(query(0x8003, 'alias-from-file.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x0a'
                ipv6_query = bytearray(query(0x8004, 'host-from-file.example'))
                ipv6_query[-3] = 28
                client.sendto(ipv6_query, ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-16:] == socket.inet_pton(socket.AF_INET6, '2001:db8::10')
                client.sendto(query(0x8005, 'nickname.example'), ('127.0.0.1', listen))
                cname_answer = client.recvfrom(4096)[0]
                assert cname_answer[7] == 1 and b'\x00\x05\x00\x01' in cname_answer
                assert cname_answer.endswith(b'\x0ehost-from-file\x07example\x00')
        finally:
            process.terminate()
            process.wait(timeout=2)
        config.write_text(config.read_text() + 'unexpected-directive yes\n')
        rejected = subprocess.run(command + ['--config', str(config)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  timeout=2)
        assert rejected.returncode != 0, 'unknown config directive must fail closed'
        invalid_refresh = subprocess.run(command + ['--listen', f'127.0.0.1:{listen}',
                                                 '--upstream', f'127.0.0.1:{upstream}',
                                                 '--stale-refresh', 'yes'],
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                         timeout=2)
        assert invalid_refresh.returncode != 0, 'refresh requires a bounded stale window'
        config.write_text(config.read_text().replace('unexpected-directive yes\n', ''))
        (root / 'hosts').write_text('not-an-ip broken.example\n')
        rejected_hosts = subprocess.run(command + ['--check-config', '--config', str(config)],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                        timeout=2)
        assert rejected_hosts.returncode != 0, 'invalid hosts file must fail closed'
        invalid_cname = subprocess.run(command + ['--check-config', '--listen', f'127.0.0.1:{listen}',
                                                  '--upstream', f'127.0.0.1:{upstream}',
                                                  '--cname', 'loop.example=loop.example'],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                       timeout=2)
        assert invalid_cname.returncode != 0, 'self-referential CNAME must fail closed'
    print('PASS: strict config file, relative block/hosts files and local rules')


def run_control_api(command: list[str]) -> None:
    listen = free_port()
    control = free_port()
    upstream = free_port()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--control-listen', f'127.0.0.1:{control}',
                                '--upstream', f'127.0.0.1:{upstream}',
                                '--query-log-entries', '8',
                                '--analytics-entries', '8',
                                '--time-buckets', 'yes',
                                '--address', 'local-control.example=192.0.2.3',
                                '--address', '.analytics.example=192.0.2.4',
                                '--block', 'blocked-control.example'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'control engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            client.sendto(query(0x9001, 'local-control.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x03'
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/health')
        health = connection.getresponse()
        assert health.status == 200 and json.loads(health.read())['status'] == 'ok'
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/stats')
        stats = connection.getresponse()
        assert stats.status == 200 and json.loads(stats.read())['queries'] >= 1
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/status')
        status = connection.getresponse()
        status_data = json.loads(status.read())
        assert status.status == 200 and status_data['product'] == 'DigitalWRT DNS'
        assert status_data['queries'] >= 1 and status_data['upstreams'] == 1
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/upstreams')
        response = connection.getresponse()
        servers = json.loads(response.read())['upstreams']
        assert response.status == 200 and len(servers) == 1
        assert servers[0]['transport'] == 'plain' and servers[0]['attempts'] == 0
        assert servers[0]['last_error'] == 'none'
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/queries')
        response = connection.getresponse()
        history = json.loads(response.read())
        assert response.status == 200 and history['capacity'] == 8
        assert len(history['queries']) == 1
        assert history['queries'][0]['domain'] == 'local-control.example'
        assert history['queries'][0]['qtype'] == 1 and history['queries'][0]['rcode'] == 0
        connection.close()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            client.sendto(query(0x9002, 'blocked-control.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][3] & 15 == 3
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/metrics')
        response = connection.getresponse()
        metrics = json.loads(response.read())
        assert response.status == 200 and metrics['queries'] == 2
        assert metrics['completed'] == 2 and metrics['blocked'] == 1
        assert metrics['average_duration_us'] >= 0
        assert metrics['cache_hit_rate_basis_points'] == 0
        connection.close()
        for path, key, length in (('/v1/stats/hourly', 'hourly', 24),
                                  ('/v1/stats/daily', 'daily', 31)):
            connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
            connection.request('GET', path)
            response = connection.getresponse()
            counts = json.loads(response.read())
            assert response.status == 200 and counts['enabled']
            assert len(counts[key]) == length and counts[key][-1]['queries'] == 2
            connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/top/domains')
        response = connection.getresponse()
        top_domains = json.loads(response.read())
        assert response.status == 200 and top_domains['capacity'] == 8
        assert len(top_domains['domains']) == 2
        assert {row['domain'] for row in top_domains['domains']} == {
            'local-control.example', 'blocked-control.example'}
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/top/clients')
        response = connection.getresponse()
        top_clients = json.loads(response.read())
        assert response.status == 200 and top_clients['clients'] == [
            {'client': '127.0.0.1', 'queries': 2, 'error': 0}]
        connection.close()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in range(10):
                client.sendto(query(0x9050 + identity, f'{identity}.analytics.example'),
                              ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x04'
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/top/domains')
        response = connection.getresponse()
        assert json.loads(response.read())['tracked'] == 8
        connection.close()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in range(20):
                client.sendto(query(0x9080 + identity, 'late.analytics.example'),
                              ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x04'
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/top/domains')
        response = connection.getresponse()
        top = json.loads(response.read())
        assert top['approximate'] and top['tracked'] == 8
        assert top['domains'][0]['domain'] == 'late.analytics.example'
        connection.close()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in range(0x9010, 0x901a):
                client.sendto(query(identity, 'local-control.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x03'
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/queries')
        response = connection.getresponse()
        assert len(json.loads(response.read())['queries']) == 8
        connection.close()
    finally:
        process.terminate()
        process.wait(timeout=2)
    rejected = subprocess.run(command + ['--upstream', f'127.0.0.1:{upstream}',
                                      '--control-listen', f'0.0.0.0:{control}'],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
    assert rejected.returncode != 0, 'control API must reject non-loopback bind'
    print('PASS: loopback-only control API data routes and bind guard')


def run_cache_flush(command: list[str]) -> None:
    upstream = free_port()
    listen = free_port()
    control = free_port()
    stop = threading.Event()
    counts = {'udp': 0}
    thread = threading.Thread(target=serve_upstream, args=(upstream, stop, counts), daemon=True)
    thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--control-listen', f'127.0.0.1:{control}',
                                '--upstream', f'127.0.0.1:{upstream}',
                                '--cache-entries', '8'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'cache flush engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in (0x9101, 0x9102):
                client.sendto(query(identity, 'flush.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            assert counts['udp'] == 1, 'warm answer must come from cache'
            connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
            connection.request('GET', '/v1/cache/flush')
            response = connection.getresponse()
            assert response.status == 404
            response.read()
            connection.close()
            connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
            connection.request('POST', '/v1/cache/flush', body=b'')
            response = connection.getresponse()
            assert response.status == 200 and json.loads(response.read())['cleared'] == 1
            connection.close()
            connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
            connection.request('GET', '/v1/status')
            response = connection.getresponse()
            assert json.loads(response.read())['cache_entries'] == 0
            connection.close()
            client.sendto(query(0x9103, 'flush.example'), ('127.0.0.1', listen))
            assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            assert counts['udp'] == 2, 'next answer must refresh from upstream'
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)
    print('PASS: POST cache flush invalidates cache without changing DNS service')


def run_upstream_cooldown(command: list[str]) -> None:
    failing = free_port()
    healthy = free_port()
    listen = free_port()
    control = free_port()
    stop = threading.Event()
    failures = {'servfail': 0}
    successes = {'udp': 0}
    threads = [threading.Thread(target=serve_failure, args=(failing, stop, failures), daemon=True),
               threading.Thread(target=serve_upstream, args=(healthy, stop, successes), daemon=True)]
    for thread in threads:
        thread.start()
    process = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                '--control-listen', f'127.0.0.1:{control}',
                                '--upstream', f'127.0.0.1:{failing}',
                                '--upstream', f'127.0.0.1:{healthy}',
                                '--retry-servfail', 'yes', '--cache-entries', '0',
                                '--event-log-entries', '8'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'cooldown engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(2)
            for index in range(3):
                client.sendto(query(0xa001 + index, f'cooldown{index}.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
            assert failures['servfail'] == 1, 'failed upstream was queried again during cooldown'
            assert successes['udp'] == 3
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/log')
        response_data = json.loads(connection.getresponse().read())
        assert response_data['capacity'] == 8
        assert len(response_data['events']) == 1
        assert response_data['events'][0]['upstream'] == 1
        assert response_data['events'][0]['kind'] == 'upstream_failed'
        assert response_data['events'][0]['reason'] == 'servfail'
        assert response_data['events'][0]['timestamp'] > 0
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('POST', '/v1/log/clear', body=b'')
        assert json.loads(connection.getresponse().read())['cleared'] == 1
        connection.close()
        connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
        connection.request('GET', '/v1/log')
        assert json.loads(connection.getresponse().read())['events'] == []
        connection.close()
        print('PASS: failed-upstream cooldown, bounded event log and clear control')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        for thread in threads:
            thread.join(timeout=1)


def run_cache_persistence(command: list[str]) -> None:
    upstream = free_port()
    listen = free_port()
    control = free_port()
    stop = threading.Event()
    counts = {'udp': 0}
    thread = threading.Thread(target=serve_upstream, args=(upstream, stop, counts), daemon=True)
    thread.start()
    with tempfile.TemporaryDirectory(prefix='dwrt-cache-') as folder:
        cache = Path(folder) / 'cache.bin'
        args = command + ['--listen', f'127.0.0.1:{listen}',
                          '--control-listen', f'127.0.0.1:{control}',
                          '--upstream', f'127.0.0.1:{upstream}',
                          '--cache-file', str(cache), '--cache-checkpoint-seconds', '1',
                          '--timeout-ms', '200']
        first = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.15)
            assert first.poll() is None
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0xb001), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
                client.sendto(query(0xb003, 'missing.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 3
            deadline = time.monotonic() + 3
            while not cache.is_file() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert cache.is_file() and cache.stat().st_size <= 1_048_576
            assert cache.stat().st_mode & 0o777 == 0o600, 'checkpoint must be private'
            connection = http.client.HTTPConnection('127.0.0.1', control, timeout=1)
            connection.request('POST', '/v1/cache/flush', body=b'')
            response = connection.getresponse()
            assert response.status == 200 and json.loads(response.read())['cleared'] >= 2
            connection.close()
            assert int.from_bytes(cache.read_bytes()[16:18], 'big') == 0, 'flush must clear checkpoint'
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0xb006), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
                client.sendto(query(0xb007, 'missing.example'), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 3
            time.sleep(1.1)
        finally:
            first.terminate()
            first.wait(timeout=2)
            stop.set()
            thread.join(timeout=1)
        second = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.15)
            assert second.poll() is None
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0xb002), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][-4:] == b'\xc0\x00\x02\x01'
                different_type = bytearray(query(0xb004, 'missing.example'))
                different_type[-3] = 28
                client.sendto(different_type, ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 3
            assert counts['udp'] == 4, f'warm cache was not restored after restart: {counts}'
            assert counts['missing'] == 2, f'negative cache was not restored across question types: {counts}'
        finally:
            second.terminate()
            second.wait(timeout=2)
        expired = bytearray(cache.read_bytes())
        expired[8:16] = (0).to_bytes(8, 'big')
        cache.write_bytes(expired)
        third = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.15)
            assert third.poll() is None
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(1)
                client.sendto(query(0xb005), ('127.0.0.1', listen))
                assert client.recvfrom(4096)[0][3] & 15 == 2, 'expired checkpoint was restored'
        finally:
            third.terminate()
            third.wait(timeout=2)
    print('PASS: bounded checkpoint flushes atomically and restores warm answer after restart')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: integration.py COMMAND [ARGUMENTS...]')
    run(sys.argv[1:])
    run_pending_datagrams(sys.argv[1:])
    run_servfail_retry(sys.argv[1:])
    run_stale_fallback(sys.argv[1:])
    run_stale_refresh(sys.argv[1:])
    run_multiple_listeners(sys.argv[1:])
    run_listener_profiles(sys.argv[1:])
    run_config_file(sys.argv[1:])
    run_control_api(sys.argv[1:])
    run_cache_flush(sys.argv[1:])
    run_upstream_cooldown(sys.argv[1:])
    run_cache_persistence(sys.argv[1:])
