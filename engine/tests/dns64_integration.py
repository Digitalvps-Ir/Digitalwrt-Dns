#!/usr/bin/env python3
"""Exercise DNS64 through the resolver with a local UDP upstream."""

import ipaddress
import socket
import struct
import subprocess
import sys
import threading

from tls_integration import free_port

A = 1
AAAA = 28


def wire_name(name):
    return b''.join(bytes([len(label)]) + label.encode('ascii') for label in name.split('.')) + b'\0'


def query(name, rrtype, flags=0x100, edns=False):
    packet = struct.pack('!HHHHHH', 42, flags, 1, 0, 0, int(edns))
    packet += wire_name(name) + struct.pack('!HH', rrtype, 1)
    if edns:
        packet += b'\0' + struct.pack('!HHIH', 41, 1232, 0x8000, 0)
    return packet


def rr(owner, rrtype, value, ttl=120):
    return owner + struct.pack('!HHIH', rrtype, 1, ttl, len(value)) + value


def run_upstream(sock, stop):
    while not stop.is_set():
        try:
            packet, client = sock.recvfrom(4096)
        except socket.timeout:
            continue
        name_end = packet.index(b'\0', 12) + 1
        question = packet[12:name_end + 4]
        rrtype = struct.unpack_from('!H', packet, name_end)[0]
        name = packet[13:name_end - 1].split(b'\x07')[0]
        header = 0x8180
        answers = []
        authority = []
        if name == b'nxdomain':
            header |= 3
        elif name == b'authdata':
            header |= 0x20
        elif name == b'existing' and rrtype == AAAA:
            answers.append(rr(b'\xc0\x0c', AAAA, ipaddress.ip_address('2001:db8::8').packed))
        elif name == b'overflow' and rrtype == AAAA:
            header |= 0x200
        elif name == b'alias':
            alias = wire_name('target.example')
            answers.append(rr(b'\xc0\x0c', 5, alias, 40))
            if rrtype == A:
                owner = struct.pack('!H', 0xC000 | (12 + len(question) + 12))
                answers.append(rr(owner, A, b'\x08\x08\x04\x04'))
        elif rrtype == A:
            ip = b'\xc0\xa8\x00\x01' if name == b'private' else b'\x08\x08\x04\x04'
            answers.append(rr(b'\xc0\x0c', A, ip))
        if rrtype == AAAA and name in (b'missing', b'alias'):
            soa = wire_name('ns.example') + wire_name('host.example') + struct.pack('!IIIII', 1, 1, 1, 1, 15)
            authority.append(rr(wire_name('example'), 6, soa, 25))
        response = packet[:2] + struct.pack('!HHHHH', header, 1, len(answers), len(authority), 0)
        sock.sendto(response + question + b''.join(answers + authority), client)


def run(command):
    stop = threading.Event()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as upstream:
        upstream.bind(('127.0.0.1', 0))
        upstream.settimeout(0.1)
        thread = threading.Thread(target=run_upstream, args=(upstream, stop))
        thread.start()
        child = None
        try:
            listen = free_port()
            port = upstream.getsockname()[1]
            child = subprocess.Popen(command + ['--listen', f'127.0.0.1:{listen}',
                                     '--upstream', f'127.0.0.1:{port}', '--dns64', '64:ff9b::/96',
                                     '--address', 'local.example=8.8.4.4'], stderr=subprocess.PIPE)
            assert b'listening' in child.stderr.readline()
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(3)
                client.connect(('127.0.0.1', listen))
                def ask(name, kind=AAAA, **kwargs):
                    client.send(query(f'{name}.example', kind, **kwargs))
                    return client.recv(4096)
                expected = ipaddress.ip_address('64:ff9b::808:404').packed
                for name, count in [('missing', 1), ('alias', 2), ('local', 1)]:
                    result = ask(name)
                    assert result[7] == count and result.endswith(expected), result.hex()
                    if name != 'local':
                        assert result[-22:-18] == struct.pack('!I', 15), result.hex()
                assert ask('existing').endswith(ipaddress.ip_address('2001:db8::8').packed)
                assert ask('missing', A).endswith(b'\x08\x08\x04\x04')
                for name, kwargs in [('private', {}), ('missing', {'flags': 0x110}),
                                     ('missing', {'edns': True}), ('authdata', {})]:
                    result = ask(name, **kwargs)
                    assert result[7] == 0, result.hex()
                assert ask('nxdomain')[3] & 15 == 3
                assert ask('overflow')[3] & 15 == 2  # Truncated UDP triggers TCP; fixture has no TCP listener.
        finally:
            if child is not None:
                child.terminate()
                child.wait(timeout=5)
            stop.set()
            thread.join(timeout=2)
    print('PASS: DNS64 NODATA, CNAME, local address, SOA TTL, native AAAA, CD/DO and AD, private IPv4, NXDOMAIN and truncation')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('usage: dns64_integration.py COMMAND [ARGUMENTS...]')
    run(sys.argv[1:])
