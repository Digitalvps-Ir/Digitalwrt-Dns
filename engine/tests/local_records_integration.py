#!/usr/bin/env python3
"""Verify local record wire format, policy precedence, and UDP truncation."""

import socket
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from integration import free_port, query


def ask(address, name, kind, tcp=False, edns=False):
    packet = bytearray(query(0xBEEF, name, edns=edns))
    end = len(query(0xBEEF, name))
    struct.pack_into('!H', packet, end - 4, kind)
    if tcp:
        with socket.create_connection(address, timeout=3) as client, client.makefile('rb') as reply:
            client.sendall(struct.pack('!H', len(packet)) + packet)
            length = struct.unpack('!H', reply.read(2))[0]
            result = reply.read(length)
    else:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.settimeout(3)
            client.connect(address)
            client.send(packet)
            result = client.recv(4096)
    assert result[:2] == packet[:2] and result[12:end] == packet[12:end]
    return result, end


def answers(packet, end):
    count = struct.unpack_from('!H', packet, 6)[0]
    for _ in range(count):
        assert packet[end:end + 2] == b'\xc0\x0c'
        kind, rrclass, ttl, size = struct.unpack_from('!HHIH', packet, end + 2)
        assert rrclass == 1 and ttl == 60
        end += 12
        assert len(packet) >= end + size
        yield kind, packet[end:end + size]
        end += size


def strings(record):
    chunks = []
    while record:
        length = record[0]
        assert 1 + length <= len(record)
        chunks.append(record[1:1 + length].decode('utf-8'))
        record = record[1 + length:]
    return chunks


def run(command):
    port = free_port()
    address = ('127.0.0.1', port)
    long_txt = 'v=DKIM1 p=' + 'é' * 310
    with tempfile.TemporaryDirectory(prefix='dwrt-rr-') as tmp:
        config = Path(tmp) / 'engine.conf'
        config.write_text(
            f'listen 127.0.0.1:{port}\n'
            'upstream 127.0.0.1:9\n'
            'address example.test=192.0.2.7\n'
            'txt-record example.test=v=spf1 -all\n'
            'txt-record example.test=v=spf1 -all\n'
            'txt-record example.test=second record\n'
            f'txt-record long.example.test={long_txt}\n'
            'txt-record empty.example.test=\n'
            'srv-record _sip._tcp.example.test=10,5,5060,sip.example.test.\n'
            'srv-record _sip._tcp.example.test=20,0,5061,failover.example.test\n'
            'srv-record _off._tcp.example.test=0,0,0,.\n'
            'https-record example.test=1,.;port=8443;alpn=h2,h3;mandatory=port;ipv4hint=192.0.2.7\n'
            'https-record example.test=2,backup.example.test;alpn=h2;no-default-alpn;ipv6hint=2001:db8::7\n'
            'svcb-record _demo.example.test=0,edge.example.test.\n'
            'https-record denied.example.test=1,.\n'
            'txt-record denied.example.test=must not appear\n'
            'block denied.example.test\n'
            'txt-record redirected.example.test=must not appear\n'
            'cname redirected.example.test=example.test\n',
            encoding='utf-8',
        )
        command = command + ['--config', str(config)]
        for invalid in (
            ['--srv-record', '_sip._tcp.example.test=10,5,65536,sip.example.test'],
            ['--srv-record', '_off._tcp.example.test=10,5,5060,sip.example.test'],
            ['--https-record', 'example.test=1,.;alpn=h2;alpn=h3'],
            ['--https-record', 'new.example.test=1,.;mandatory=port'],
            ['--https-record', 'new.example.test=0,edge.example.test;alpn=h2'],
            ['--https-record', 'new.example.test=1,.;no-default-alpn'],
            ['--svcb-record', '_demo.example.test=1,edge.example.test'],
            ['--svcb-record', '_invalid.example.test=1,.;ipv6hint=192.0.2.1'],
            ['--txt-record', '.example.test=wildcards are invalid'],
            ['--txt-record', f'long.example.test={"x" * 1025}'],
        ):
            result = subprocess.run([command[0], '--check-config', *command[1:], *invalid],
                                    capture_output=True, timeout=5)
            assert result.returncode == 1, (invalid, result.stderr)

        process = subprocess.Popen(command, stderr=subprocess.PIPE)
        try:
            assert b'listening' in process.stderr.readline()
            message, end = ask(address, 'ExAmPle.TeSt', 16)
            assert [(kind, strings(data)) for kind, data in answers(message, end)] == [
                (16, ['v=spf1 -all']), (16, ['second record']),
            ]
            message, end = ask(address, 'example.test', 1)
            assert list(answers(message, end)) == [(1, bytes([192, 0, 2, 7]))]
            message, end = ask(address, 'empty.example.test', 16)
            assert list(answers(message, end)) == [(16, b'\0')]
            message, end = ask(address, '_SiP._TcP.Example.Test', 33)
            assert list(answers(message, end)) == [
                (33, struct.pack('!HHH', 10, 5, 5060) + b'\3sip\7example\4test\0'),
                (33, struct.pack('!HHH', 20, 0, 5061) + b'\x08failover\7example\4test\0'),
            ]
            message, end = ask(address, '_off._tcp.example.test', 33)
            assert list(answers(message, end)) == [(33, b'\0' * 7)]
            message, end = ask(address, 'Example.Test', 65)
            ip6 = socket.inet_pton(socket.AF_INET6, '2001:db8::7')
            first = (b'\0\1\0' + struct.pack('!HHH', 0, 2, 3) +
                     struct.pack('!HH', 1, 6) + b'\x02h2\x02h3' +
                     struct.pack('!HHH', 3, 2, 8443) +
                     struct.pack('!HH', 4, 4) + bytes([192, 0, 2, 7]))
            second = (b'\0\2\x06backup\x07example\x04test\0' +
                      struct.pack('!HH', 1, 3) + b'\x02h2' + struct.pack('!HHHH', 2, 0, 6, 16) + ip6)
            assert list(answers(message, end)) == [(65, first), (65, second)]
            message, end = ask(address, '_demo.example.test', 64, tcp=True)
            assert list(answers(message, end)) == [(64, b'\0\0\x04edge\x07example\x04test\0')]
            message, end = ask(address, 'denied.example.test', 65)
            assert message[3] & 15 == 3 and not list(answers(message, end))
            message, end = ask(address, 'denied.example.test', 16)
            assert message[3] & 15 == 3 and not list(answers(message, end))
            message, end = ask(address, 'redirected.example.test', 16)
            assert list(answers(message, end)) == [(5, b'\7example\4test\0')]
            message, end = ask(address, 'long.example.test', 16)
            assert message[2] & 2 and not list(answers(message, end))
            for transport in ({'tcp': True}, {'edns': True}):
                message, end = ask(address, 'long.example.test', 16, **transport)
                kind, data = list(answers(message, end))[0]
                chunks = strings(data)
                assert not message[2] & 2 and kind == 16 and ''.join(chunks) == long_txt
        finally:
            process.terminate()
            process.wait(timeout=5)
    print('PASS: TXT/SRV/HTTPS/SVCB records, UTF-8 fragments, exact names, multiple records, policy precedence and UDP/TCP sizing')


if __name__ == '__main__':
    run(sys.argv[1:])
