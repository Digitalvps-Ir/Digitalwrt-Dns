#!/usr/bin/env python3
"""Local UDP/TCP upstream fixture; no public DNS or router changes."""
import socket
import struct
import subprocess
import sys
import threading
import time


def query(identity: int, name: str = 'example.com') -> bytes:
    qname = b''.join(bytes([len(label)]) + label.encode('ascii') for label in name.split('.')) + b'\x00'
    return struct.pack('!HHHHHH', identity, 0x0100, 1, 0, 0, 0) + qname + b'\x00\x01\x00\x01'


def response(request: bytes) -> bytes:
    header = request[:2] + struct.pack('!HHHHH', 0x8180, 1, 1, 0, 0)
    answer = b'\xc0\x0c\x00\x01\x00\x01' + struct.pack('!I', 20) + b'\x00\x04\xc0\x00\x02\x01'
    return header + request[12:] + answer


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
            sock.sendto(response(data), peer)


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
        time.sleep(0.15)
        assert process.poll() is None, 'engine failed to start'
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(1)
            for identity in (0x1234, 0x5678):
                client.sendto(query(identity), ('127.0.0.1', listen))
                answer = client.recvfrom(4096)[0]
                assert answer[:2] == struct.pack('!H', identity)
                assert answer[-4:] == b'\xc0\x00\x02\x01'
            assert counts['udp'] == 1, 'warm repeat was not cached'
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
        print('PASS: UDP failover, transaction IDs, cache, FORMERR, local rules, TCP client')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: integration.py COMMAND [ARGUMENTS...]')
    run(sys.argv[1:])
