#!/usr/bin/env python3
"""Check all four encrypted listeners against independent clients."""

import asyncio
import base64
import http.client
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from aioquic.asyncio import QuicConnectionProtocol, connect
from aioquic.h3.connection import H3Connection
from aioquic.h3.events import DataReceived, HeadersReceived
from aioquic.quic.configuration import QuicConfiguration

from quic_integration import certificates
from tls_integration import free_port, query, read_exact


class Http3Client(QuicConnectionProtocol):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.http = H3Connection(self._quic)
        self.response = asyncio.get_running_loop().create_future()
        self.status = b''
        self.payload = bytearray()

    def quic_event_received(self, event):
        for item in self.http.handle_event(event):
            if isinstance(item, HeadersReceived):
                self.status = dict(item.headers)[b':status']
            if isinstance(item, DataReceived):
                self.payload.extend(item.data)
            if isinstance(item, (DataReceived, HeadersReceived)) and item.stream_ended and not self.response.done():
                self.response.set_result((self.status, bytes(self.payload)))

    async def get(self, payload):
        stream = self._quic.get_next_available_stream_id()
        encoded = base64.urlsafe_b64encode(payload).rstrip(b'=')
        self.http.send_headers(stream, [(b':method', b'GET'), (b':scheme', b'https'),
                                        (b':authority', b'localhost'), (b':path', b'/dns-query?dns=' + encoded)],
                               end_stream=True)
        self.transmit()
        return await asyncio.wait_for(self.response, timeout=5)


def verify(reply, identity):
    assert reply[:2] == struct.pack('!H', identity), reply.hex()
    assert reply[3] & 15 == 0 and reply.endswith(b'\xc0\x00\x02\x2a'), reply.hex()


def tcp_tests(dot, doh, ca, host='localhost'):
    context = ssl.create_default_context(cafile=str(ca))
    with socket.create_connection((host, dot), timeout=5) as raw:
        with context.wrap_socket(raw, server_hostname=host) as stream:
            for identity in (42, 43):
                request = query(identity)
                stream.sendall(struct.pack('!H', len(request)) + request)
                length = struct.unpack('!H', read_exact(stream, 2))[0]
                verify(read_exact(stream, length), identity)
    connection = http.client.HTTPSConnection(host, doh, context=context, timeout=5)
    try:
        connection.request('POST', '/dns-query', body=query(44), headers={'Content-Type': 'application/dns-message'})
        reply = connection.getresponse()
        assert reply.status == 200 and reply.getheader('Content-Type') == 'application/dns-message'
        verify(reply.read(), 44)
    finally:
        connection.close()

    # Error responses may close the connection with an unread request body.
    # Check each case independently from the other requests.
    for content_type, payload, expected in (
        ('text/plain', query(44), 415),
        ('application/dns-message', b'x' * 4097, 413),
    ):
        connection = http.client.HTTPSConnection(host, doh, context=context, timeout=5)
        try:
            connection.request(
                'POST', '/dns-query', body=payload, headers={'Content-Type': content_type},
            )
            reply = connection.getresponse()
            assert reply.status == expected, (reply.status, expected)
            reply.read()
        finally:
            connection.close()


async def udp_tests(doq, doh3, ca, host='127.0.0.1'):
    config = QuicConfiguration(is_client=True, alpn_protocols=['doq'], server_name='localhost', cafile=str(ca))
    async with connect(host, doq, configuration=config) as client:
        for _ in range(2):
            reader, writer = await client.create_stream()
            data = query(0)
            writer.write(struct.pack('!H', len(data)) + data)
            writer.write_eof()
            prefix = await asyncio.wait_for(reader.readexactly(2), timeout=5)
            verify(await asyncio.wait_for(reader.readexactly(int.from_bytes(prefix, 'big')), timeout=5), 0)
            assert await reader.read() == b''
    config = QuicConfiguration(is_client=True, alpn_protocols=['h3'], server_name='localhost', cafile=str(ca))
    async with connect(host, doh3, configuration=config, create_protocol=Http3Client) as client:
        status, response = await client.get(query(45))
        assert status == b'200', status
        verify(response, 45)


def run(command):
    with tempfile.TemporaryDirectory(prefix='dwrt-encrypted-') as tmp:
        root = Path(tmp)
        certificates(root)
        listen, dot, doh, doq, doh3 = (free_port() for _ in range(5))
        args = command + ['--listen', f'127.0.0.1:{listen}', '--upstream', '127.0.0.1:53',
                          '--address', 'example.com=192.0.2.42', '--dot-listen', f'127.0.0.1:{dot}',
                          '--doh-listen', f'127.0.0.1:{doh}', '--doq-listen', f'127.0.0.1:{doq}',
                          '--doh3-listen', f'127.0.0.1:{doh3}',
                          '--encrypted-cert', str(root / 'server.pem'), '--encrypted-key', str(root / 'server.key')]
        child = subprocess.Popen(args, stderr=subprocess.PIPE)
        try:
            banner = child.stderr.readline()
            assert b'listening' in banner, banner
            tcp_tests(dot, doh, root / 'ca.pem')
            asyncio.run(udp_tests(doq, doh3, root / 'ca.pem'))
        finally:
            child.terminate()
            child.wait(timeout=5)
    print('PASS: independent clients on inbound DoT, HTTPS DoH, DoQ and HTTP3 DoH; size/type guards')


if __name__ == '__main__':
    run(sys.argv[1:])
