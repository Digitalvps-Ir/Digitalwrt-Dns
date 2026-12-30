#!/usr/bin/env python3
"""Independent loopback DoQ and HTTP/3 interoperability checks using aioquic."""

import asyncio
import socket
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from aioquic.asyncio import QuicConnectionProtocol, serve
from aioquic.h3.connection import H3Connection
from aioquic.h3.events import DataReceived, HeadersReceived
from aioquic.quic.configuration import QuicConfiguration
from aioquic.quic.events import StreamDataReceived

from tls_integration import answer, free_port, query


class Fixture(QuicConnectionProtocol):
    def __init__(self, *args, protocol, faults, counts, **kwargs):
        super().__init__(*args, **kwargs)
        self.http = H3Connection(self._quic) if protocol == 'h3' else None
        self.faults = faults
        self.counts = counts
        self.requests = {}
        counts['connections'] += 1

    def quic_event_received(self, event):
        if self.http:
            for item in self.http.handle_event(event):
                if isinstance(item, HeadersReceived):
                    headers = dict(item.headers)
                    assert headers[b':method'] == b'POST'
                    assert headers[b':path'] == b'/dns-query'
                    assert headers[b'content-type'] == b'application/dns-message'
                elif isinstance(item, DataReceived):
                    self.receive(item.stream_id, item.data, item.stream_ended)
        elif isinstance(event, StreamDataReceived):
            self.receive(event.stream_id, event.data, event.end_stream)

    def receive(self, stream, chunk, ended):
        request = self.requests.setdefault(stream, bytearray())
        request.extend(chunk)
        if not ended:
            return
        del self.requests[stream]
        if self.http:
            payload = answer(bytes(request))
            media = b'text/plain' if self.faults else b'application/dns-message'
            self.http.send_headers(stream, [(b':status', b'200'), (b'content-type', media)])
            self.http.send_data(stream, payload[:15], end_stream=False)
            self.http.send_data(stream, payload[15:], end_stream=True)
        else:
            assert len(request) - 2 == int.from_bytes(request[:2], 'big')
            assert request[2:4] == b'\x00\x00'
            payload = answer(request[2:])
            if self.faults:
                payload = b'\x00\x01' + payload[2:]
            self._quic.send_stream_data(stream, struct.pack('!H', len(payload)) + payload, end_stream=True)
        self.counts['queries'] += 1
        self.transmit()


async def probe(command, upstream, address, ca, host, success):
    port = free_port()
    name = f'{host}/dns-query' if upstream == 'doh3' else host
    args = command + ['--listen', f'127.0.0.1:{port}', f'--{upstream}', f'{name}=127.0.0.1:{address}',
                      '--timeout-ms', '800', '--cache-entries', '0']
    if ca:
        args += ['--tls-ca-der', str(ca)]
    child = await asyncio.create_subprocess_exec(*args, stderr=asyncio.subprocess.PIPE)
    try:
        banner = await asyncio.wait_for(child.stderr.readline(), timeout=6)
        assert b'listening' in banner, banner
        replies = await asyncio.gather(*(exchange(port, identity) for identity in (0x1234, 0x5678)))
        for identity, response in zip((0x1234, 0x5678), replies):
            assert response[:2] == struct.pack('!H', identity), response
            if success:
                assert response[3] & 15 == 0 and response.endswith(b'\xc0\x00\x02\x2a'), response
            else:
                assert response[3] & 15 == 2, response
    finally:
        if child.returncode is None:
            child.terminate()
        await child.wait()


async def exchange(port, identity):
    loop = asyncio.get_running_loop()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
        client.setblocking(False)
        client.connect(('127.0.0.1', port))
        await loop.sock_sendall(client, query(identity))
        return await asyncio.wait_for(loop.sock_recv(client, 4096), timeout=5)


def certificates(directory, ip=None):
    def openssl(*args):
        subprocess.run(['openssl', *args], cwd=directory, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
            '-subj', '/CN=DigitalWRT Test CA', '-keyout', 'ca.key', '-out', 'ca.pem',
            '-addext', 'basicConstraints=critical,CA:TRUE',
            '-addext', 'keyUsage=critical,keyCertSign,cRLSign')
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost',
            '-keyout', 'server.key', '-out', 'server.csr')
    san = f'DNS:localhost,IP:{ip}' if ip else 'DNS:localhost'
    (directory / 'server.ext').write_text(f'subjectAltName={san}\nbasicConstraints=critical,CA:FALSE\n'
                                        'extendedKeyUsage=serverAuth\nkeyUsage=digitalSignature\n')
    openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
            '-CAcreateserial', '-days', '1', '-extfile', 'server.ext', '-out', 'server.pem')
    openssl('x509', '-in', 'ca.pem', '-outform', 'DER', '-out', 'ca.der')


async def run(command):
    with tempfile.TemporaryDirectory(prefix='dwrt-quic-') as tmp:
        root = Path(tmp)
        certificates(root)
        for transport, alpn in [('doq', 'doq'), ('doh3', 'h3')]:
            for faults in (False, True):
                port = free_port()
                configuration = QuicConfiguration(is_client=False, alpn_protocols=[alpn])
                configuration.load_cert_chain(root / 'server.pem', root / 'server.key')
                counts = {'queries': 0, 'connections': 0}
                server = await serve('127.0.0.1', port, configuration=configuration,
                                     create_protocol=lambda *args, **kwargs: Fixture(
                                         *args, protocol=alpn, faults=faults, counts=counts, **kwargs))
                try:
                    await probe(command, transport, port, root / 'ca.der', 'localhost', not faults)
                    if not faults:
                        assert counts == {'queries': 2, 'connections': 1}, counts
                        await probe(command, transport, port, root / 'ca.der', 'wrong.example', False)
                        await probe(command, transport, port, None, 'localhost', False)
                        assert counts['queries'] == 2, counts
                finally:
                    server.close()
    print('PASS: DoQ/HTTP3 wire exchange and reuse, DNS IDs, wrong SNI, untrusted certificate and bad replies')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: quic_integration.py COMMAND [ARGUMENTS...]')
    asyncio.run(run(sys.argv[1:]))
