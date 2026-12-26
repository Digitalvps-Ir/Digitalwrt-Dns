#!/usr/bin/env python3
"""Probe the independent resolver against three named encrypted upstreams."""

import json
import socket
import struct
import subprocess
import sys
import time


PROVIDERS = {
    "google": ("dns.google", "8.8.8.8"),
    "cloudflare": ("one.one.one.one", "1.1.1.1"),
    "digitaldns": ("dns.digitalvps.ir", "185.118.15.14"),
}


def query() -> bytes:
    return struct.pack('!HHHHHH', 0xD017, 0x0100, 1, 0, 0, 0) + b'\x07example\x03com\x00\x00\x01\x00\x01'


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def probe(binary: str, provider: str, host: str, address: str, transport: str) -> dict:
    port = free_port()
    target = f'{host}={address}:853' if transport == 'dot' else f'{host}/dns-query={address}:443'
    process = subprocess.Popen([binary, '--listen', f'127.0.0.1:{port}',
                                f'--{transport}', target, '--timeout-ms', '4000',
                                '--workers', '1', '--cache-entries', '0'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        time.sleep(0.15)
        if process.poll() is not None:
            raise RuntimeError(process.stderr.read().decode(errors='replace')[:300])
        started = time.monotonic()
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(5)
            client.sendto(query(), ('127.0.0.1', port))
            answer = client.recvfrom(4096)[0]
        if len(answer) < 12 or answer[:2] != b'\xd0\x17' or answer[2] & 0x80 == 0:
            raise ValueError('invalid DNS response')
        return {'provider': provider, 'transport': transport, 'rcode': answer[3] & 15,
                'answers': struct.unpack_from('!H', answer, 6)[0],
                'milliseconds': round((time.monotonic() - started) * 1000)}
    finally:
        process.terminate()
        process.wait(timeout=2)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit('usage: probe-engine-encrypted-upstreams.py ENGINE_BINARY')
    for provider, (host, address) in PROVIDERS.items():
        for transport in ('dot', 'doh'):
            try:
                result = probe(sys.argv[1], provider, host, address, transport)
            except Exception as error:
                result = {'provider': provider, 'transport': transport,
                          'error': f'{type(error).__name__}: {error}'}
            print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()
