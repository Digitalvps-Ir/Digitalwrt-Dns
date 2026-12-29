#!/usr/bin/env python3
"""Local certificate-verified DoT/DoH fixtures for the independent engine."""

import socket
import select
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path


def query(identity: int) -> bytes:
    return struct.pack('!HHHHHH', identity, 0x0100, 1, 0, 0, 0) + b'\x07example\x03com\x00\x00\x01\x00\x01'


def answer(request: bytes) -> bytes:
    header = request[:2] + struct.pack('!HHHHH', 0x8180, 1, 1, 0, 0)
    record = b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x1e\x00\x04\xc0\x00\x02\x2a'
    return header + request[12:] + record


def read_exact(connection, length: int) -> bytes:
    data = bytearray()
    while len(data) < length:
        part = connection.recv(length - len(data))
        if not part:
            raise ConnectionError('short fixture request')
        data.extend(part)
    return bytes(data)


def serve(listener: socket.socket, context: ssl.SSLContext, mode: str, stop: threading.Event,
          stats: dict[str, int]) -> None:
    listener.settimeout(0.1)
    while not stop.is_set():
        try:
            raw, _ = listener.accept()
        except socket.timeout:
            continue
        threading.Thread(target=handle_connection, args=(raw, context, mode, stop, stats),
                         daemon=True).start()


def handle_connection(raw: socket.socket, context: ssl.SSLContext, mode: str,
                      stop: threading.Event, stats: dict[str, int]) -> None:
    try:
        raw.settimeout(1)
        with context.wrap_socket(raw, server_side=True) as connection:
            stats['connections'] += 1
            served = 0
            while not stop.is_set():
                if mode == 'dot':
                    size = struct.unpack('!H', read_exact(connection, 2))[0]
                    payload = answer(read_exact(connection, size))
                    connection.sendall(struct.pack('!H', len(payload)) + payload)
                else:
                    request = bytearray()
                    while b'\r\n\r\n' not in request:
                        request.extend(connection.recv(4096))
                    header, body = bytes(request).split(b'\r\n\r\n', 1)
                    length = int(next(line.split(b':', 1)[1].strip() for line in header.split(b'\r\n')
                                      if line.lower().startswith(b'content-length:')))
                    if len(body) < length:
                        body += read_exact(connection, length - len(body))
                    payload = answer(body[:length])
                    if mode == 'doh_chunked':
                        middle = len(payload) // 2
                        chunks = (f'{middle:x}\r\n'.encode() + payload[:middle] + b'\r\n'
                                  + f'{len(payload) - middle:x}\r\n'.encode()
                                  + payload[middle:] + b'\r\n0\r\n\r\n')
                        response = (b'HTTP/1.1 200 OK\r\nContent-Type: application/dns-message\r\n'
                                    b'Transfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n'
                                    + chunks)
                    else:
                        response = (b'HTTP/1.1 200 OK\r\nContent-Type: application/dns-message\r\n'
                                    + f'Content-Length: {len(payload)}\r\nConnection: keep-alive\r\n\r\n'.encode()
                                    + payload)
                    if mode == 'doh_chunked':
                        # Force the final empty trailer line into a later TLS read.
                        connection.sendall(response[:-2])
                        time.sleep(0.05)
                        connection.sendall(response[-2:])
                    else:
                        connection.sendall(response)
                stats['queries'] += 1
                served += 1
                if stats.get('close_after') == served:
                    break
    except (OSError, ValueError, StopIteration):
        raw.close()


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def engine_probe(command: list[str], mode: str, tls_port: int, ca: Path | None,
                 host: str, expect_success: bool, stats: dict[str, int],
                 expected_connections: int = 1, proxy_port: int | None = None) -> None:
    listen = free_port()
    upstream = f'{host}=127.0.0.1:{tls_port}' if mode == 'dot' else f'{host}/dns-query=127.0.0.1:{tls_port}'
    transport = 'dot' if mode == 'dot' else 'doh'
    args = command + ['--listen', f'127.0.0.1:{listen}', f'--{transport}', upstream,
                      '--timeout-ms', '1000', '--cache-entries', '0']
    if ca:
        args += ['--tls-ca-der', str(ca)]
    if proxy_port is not None:
        args += ['--proxy-http', f'127.0.0.1:{proxy_port}']
    process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        time.sleep(0.15)
        assert process.poll() is None, 'engine failed to start'
        before = stats['connections']
        for identity in (0xE001, 0xE002) if expect_success else (0xE001,):
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(3)
                client.sendto(query(identity), ('127.0.0.1', listen))
                response = client.recvfrom(4096)[0]
            assert response[:2] == struct.pack('!H', identity)
            if expect_success:
                if response[3] & 15 != 0 or response[-4:] != b'\xc0\x00\x02\x2a':
                    process.terminate()
                    diagnostic = process.communicate(timeout=2)[1].decode(errors='replace')
                    raise AssertionError(f'{mode} returned rcode={response[3] & 15}, '
                                         f'answer={response.hex()}, stderr={diagnostic[:400]}')
            else:
                assert response[3] & 15 == 2, 'invalid TLS identity unexpectedly accepted'
        if expect_success:
            actual = stats['connections'] - before
            assert actual == expected_connections, f'{mode} TLS connections: {actual}'
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=2)


def serve_http_proxy(listener: socket.socket, tls_port: int, stop: threading.Event) -> None:
    listener.settimeout(0.1)
    while not stop.is_set():
        try:
            connection, _ = listener.accept()
        except socket.timeout:
            continue
        def tunnel(connection=connection):
            try:
                with connection:
                    connection.settimeout(2)
                    header = bytearray()
                    while not header.endswith(b'\r\n\r\n'):
                        assert len(header) < 8192
                        header.extend(read_exact(connection, 1))
                    assert header.startswith(f'CONNECT 127.0.0.1:{tls_port} HTTP/1.1\r\n'.encode())
                    with socket.create_connection(('127.0.0.1', tls_port), timeout=2) as upstream:
                        connection.sendall(b'HTTP/1.1 200 Connection established\r\n\r\n')
                        connection.settimeout(None)
                        upstream.settimeout(None)
                        while not stop.is_set():
                            ready, _, _ = select.select([connection, upstream], [], [], 0.1)
                            for source in ready:
                                payload = source.recv(65535)
                                if not payload:
                                    return
                                (upstream if source is connection else connection).sendall(payload)
            except (OSError, AssertionError):
                pass
        threading.Thread(target=tunnel, daemon=True).start()


def main(command: list[str]) -> None:
    with tempfile.TemporaryDirectory(prefix='dwrt-tls-') as folder:
        root = Path(folder)
        ca_key, ca_pem, der = root / 'ca.key', root / 'ca.pem', root / 'ca.der'
        key, request, pem = root / 'key.pem', root / 'server.csr', root / 'cert.pem'
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                        '-keyout', str(ca_key), '-out', str(ca_pem), '-days', '1',
                        '-subj', '/CN=DigitalWRT Test CA',
                        '-addext', 'basicConstraints=critical,CA:TRUE',
                        '-addext', 'keyUsage=critical,keyCertSign,cRLSign'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-keyout', str(key),
                        '-out', str(request), '-subj', '/CN=localhost'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        extension = root / 'server.ext'
        extension.write_text('subjectAltName=DNS:localhost\nbasicConstraints=critical,CA:FALSE\n'
                             'extendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n')
        subprocess.run(['openssl', 'x509', '-req', '-in', str(request), '-CA', str(ca_pem),
                        '-CAkey', str(ca_key), '-CAcreateserial', '-out', str(pem),
                        '-days', '1', '-extfile', str(extension)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['openssl', 'x509', '-in', str(ca_pem), '-outform', 'DER', '-out', str(der)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(str(pem), str(key))
        stop = threading.Event()
        listeners = []
        threads = []
        try:
            for mode in ('dot', 'doh', 'doh_chunked'):
                listener = socket.socket()
                listener.bind(('127.0.0.1', 0))
                listener.listen(8)
                listeners.append(listener)
                stats = {'connections': 0, 'queries': 0}
                thread = threading.Thread(target=serve, args=(listener, context, mode, stop, stats), daemon=True)
                thread.start()
                threads.append(thread)
                port = listener.getsockname()[1]
                engine_probe(command, mode, port, der, 'localhost', True, stats)
                proxy_listener = socket.socket()
                proxy_listener.bind(('127.0.0.1', 0))
                proxy_listener.listen(8)
                proxy_thread = threading.Thread(target=serve_http_proxy,
                                                args=(proxy_listener, port, stop), daemon=True)
                proxy_thread.start()
                engine_probe(command, mode, port, der, 'localhost', True, stats,
                             proxy_port=proxy_listener.getsockname()[1])
                threads.append(proxy_thread)
                listeners.append(proxy_listener)
                stats['close_after'] = 1
                engine_probe(command, mode, port, der, 'localhost', True, stats, 2)
                stats.pop('close_after')
                engine_probe(command, mode, port, der, 'wrong.example', False, stats)
                engine_probe(command, mode, port, None, 'localhost', False, stats)
        finally:
            stop.set()
            for thread in threads:
                thread.join(timeout=1)
            for listener in listeners:
                listener.close()
    print('PASS: DoT/DoH direct and HTTP CONNECT, chunked keep-alive, certificate and hostname validation')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: tls_integration.py COMMAND [ARGUMENTS...]')
    main(sys.argv[1:])
