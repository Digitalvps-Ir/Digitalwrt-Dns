#!/usr/bin/env python3
"""Local UDP/TCP upstream fixture; no public DNS or router changes."""
import socket
import struct
import subprocess
import sys
import threading
import time


def query(identity: int, name: str = 'example.com', edns: bool = False, dnssec: bool = False) -> bytes:
    qname = b''.join(bytes([len(label)]) + label.encode('ascii') for label in name.split('.')) + b'\x00'
    additional = b'\x00\x00\x29\x10\x00\x00\x00' + (b'\x80' if dnssec else b'\x00') + b'\x00\x00\x00' if edns else b''
    return struct.pack('!HHHHHH', identity, 0x0100, 1, 0, 0, int(edns)) + qname + b'\x00\x01\x00\x01' + additional


def response(request: bytes) -> bytes:
    at = 12
    while request[at]:
        at += request[at] + 1
    at += 5
    has_edns = struct.unpack_from('!H', request, 10)[0] == 1
    header = request[:2] + struct.pack('!HHHHH', 0x8180, 1, 1, 0, int(has_edns))
    answer = b'\xc0\x0c\x00\x01\x00\x01' + struct.pack('!I', 20) + b'\x00\x04\xc0\x00\x02\x01'
    opt = b'\x00\x00\x29\x10\x00\x00\x00\x00\x00\x00\x00' if has_edns else b''
    return header + request[12:at] + answer + opt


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
        print('PASS: UDP failover, IDs, plain/EDNS cache, DNSSEC bypass, FORMERR, local rules, TCP client')
    finally:
        process.terminate()
        process.wait(timeout=2)
        stop.set()
        thread.join(timeout=1)


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: integration.py COMMAND [ARGUMENTS...]')
    run(sys.argv[1:])
