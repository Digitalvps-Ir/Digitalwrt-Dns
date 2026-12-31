#!/usr/bin/env python3
"""Check that live request windows count actual UDP and TCP ingress."""
import json
import socket
import struct
import subprocess
import sys
import time
from urllib.request import urlopen

from integration import free_port, query


def run(command):
    port, control = free_port(), free_port()
    with subprocess.Popen(command + [
        '--listen', f'127.0.0.1:{port}', '--upstream', '127.0.0.1:9',
        '--control-listen', f'127.0.0.1:{control}', '--address', 'local.test=192.0.2.7',
    ], stderr=subprocess.PIPE) as engine:
        try:
            assert b'listening' in engine.stderr.readline()
            address = ('127.0.0.1', port)
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(3)
                for index in range(18):
                    packet = query(90 + index, 'local.test')
                    client.sendto(packet, address)
                    assert client.recv(4096)[:2] == packet[:2]
            with socket.create_connection(address, timeout=3) as client, client.makefile('rb') as reply:
                packet = query(120, 'local.test')
                client.sendall(struct.pack('!H', len(packet)) + packet)
                size = struct.unpack('!H', reply.read(2))[0]
                assert reply.read(size)[:2] == packet[:2]

            def read_windows():
                with urlopen(f'http://127.0.0.1:{control}/v1/metrics', timeout=2) as response:
                    data = json.load(response)
                assert data['queries'] == 19
                return data['request_windows']

            deadline = time.monotonic() + 4
            while time.monotonic() < deadline:
                counts = read_windows()
                if counts['last_minute'] == 19:
                    break
                time.sleep(0.05)
            assert counts['last_minute'] == counts['last_hour'] == counts['last_day'] == 19, counts
            assert sum(counts['recent_seconds']) == 19 and max(counts['recent_seconds']) > 0
            time.sleep(1.1)
            idle = read_windows()
            assert idle['last_second'] == 0 and idle['last_minute'] == 19, idle
        finally:
            engine.terminate()
    print('PASS: 18 UDP + 1 TCP queries reach all windows; idle QPS falls to zero')


if __name__ == '__main__':
    run(sys.argv[1:])
