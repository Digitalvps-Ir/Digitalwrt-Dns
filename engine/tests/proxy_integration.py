#!/usr/bin/env python3
"""Local TCP DNS and proxy fixtures; no public network or router changes."""

import select
import socket
import struct
import subprocess
import sys
import threading
import time

from integration import free_port, query, response


def read_exact(connection: socket.socket, size: int) -> bytes:
    data = bytearray()
    while len(data) < size:
        part = connection.recv(size - len(data))
        if not part:
            raise ConnectionError('short fixture request')
        data.extend(part)
    return bytes(data)


def listener(port: int, handler, stop: threading.Event) -> None:
    with socket.socket() as server:
        server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        server.bind(('127.0.0.1', port))
        server.listen(8)
        server.settimeout(0.1)
        while not stop.is_set():
            try:
                client, _ = server.accept()
            except socket.timeout:
                continue
            threading.Thread(target=handler, args=(client,), daemon=True).start()


def main(command: list[str]) -> None:
    stop = threading.Event()
    dns_port = free_port()
    proxy_port = free_port()
    counts = {'dns': 0, 'proxy': 0}

    def handle_dns(connection: socket.socket) -> None:
        try:
            with connection:
                connection.settimeout(2)
                size = struct.unpack('!H', read_exact(connection, 2))[0]
                payload = response(read_exact(connection, size))
                counts['dns'] += 1
                connection.sendall(struct.pack('!H', len(payload)) + payload)
        except (OSError, ValueError):
            pass

    def handle_proxy(connection: socket.socket, mode: str, proxy_stop: threading.Event) -> None:
        try:
            with connection:
                connection.settimeout(2)
                if mode == 'socks5':
                    assert read_exact(connection, 3) == b'\x05\x01\x00'
                    connection.sendall(b'\x05\x00')
                    assert read_exact(connection, 4) == b'\x05\x01\x00\x01'
                    target = read_exact(connection, 6)
                    assert target == socket.inet_aton('127.0.0.1') + struct.pack('!H', dns_port)
                    connection.sendall(b'\x05\x00\x00\x01' + target)
                else:
                    header = bytearray()
                    while not header.endswith(b'\r\n\r\n'):
                        assert len(header) < 8192
                        header.extend(read_exact(connection, 1))
                    assert header.startswith(f'CONNECT 127.0.0.1:{dns_port} HTTP/1.1\r\n'.encode())
                    connection.sendall(b'HTTP/1.1 200 Connection established\r\n\r\n')
                counts['proxy'] += 1
                with socket.create_connection(('127.0.0.1', dns_port), timeout=2) as upstream:
                    connection.settimeout(None)
                    upstream.settimeout(None)
                    while not proxy_stop.is_set():
                        ready, _, _ = select.select([connection, upstream], [], [], 0.1)
                        for source in ready:
                            payload = source.recv(65535)
                            if not payload:
                                return
                            (upstream if source is connection else connection).sendall(payload)
        except (OSError, AssertionError):
            pass

    dns_thread = threading.Thread(target=listener, args=(dns_port, handle_dns, stop), daemon=True)
    dns_thread.start()
    try:
        for mode in ('direct', 'socks5', 'http'):
            if mode != 'direct':
                proxy_stop = threading.Event()
                proxy_thread = threading.Thread(target=listener,
                                                args=(proxy_port, lambda client: handle_proxy(client, mode, proxy_stop), proxy_stop),
                                                daemon=True)
                proxy_thread.start()
            listen = free_port()
            args = command + ['--listen', f'127.0.0.1:{listen}',
                              '--tcp-upstream', f'127.0.0.1:{dns_port}',
                              '--cache-entries', '0', '--timeout-ms', '1000']
            if mode != 'direct':
                args.extend([f'--proxy-{mode}' if mode == 'socks5' else '--proxy-http',
                             f'127.0.0.1:{proxy_port}'])
            process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                time.sleep(0.15)
                assert process.poll() is None
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                    client.settimeout(2)
                    client.sendto(query(0x7000), ('127.0.0.1', listen))
                    result = client.recvfrom(4096)[0]
                assert result[:2] == b'\x70\x00' and result[-4:] == b'\xc0\x00\x02\x01'
            finally:
                process.terminate()
                process.wait(timeout=2)
            if mode != 'direct':
                assert counts['proxy'] == ('socks5', 'http').index(mode) + 1
                # The next fixture uses the same port after the previous listener closes.
                proxy_stop.set()
                proxy_thread.join(timeout=1)
            assert counts['dns'] == ('direct', 'socks5', 'http').index(mode) + 1
        invalid = subprocess.run(command + ['--upstream', f'127.0.0.1:{dns_port}',
                                         '--proxy-http', f'127.0.0.1:{proxy_port}'],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
        assert invalid.returncode != 0, 'UDP upstream must not bypass configured proxy'
    finally:
        stop.set()
        dns_thread.join(timeout=1)
    print('PASS: direct TCP, SOCKS5 and HTTP CONNECT DNS upstreams; UDP proxy bypass rejected')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: proxy_integration.py COMMAND [ARGUMENTS...]')
    main(sys.argv[1:])
