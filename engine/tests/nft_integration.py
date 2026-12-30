#!/usr/bin/env python3
"""Exercise the nft backend in a disposable Linux network namespace."""

import json
import socket
import subprocess
import sys
import time

from tls_integration import free_port
from policy_integration import ask, get


def run(engine, nft):
    def config(args):
        return subprocess.check_output([nft, *args], text=True)

    config(['add', 'table', 'inet', 'dwrt_test'])
    child = None
    try:
        config(['add', 'set', 'inet', 'dwrt_test', 'answers', '{', 'type', 'ipv4_addr', ';',
                'flags', 'timeout', ';', '}'])
        port, control = free_port(), free_port()
        child = subprocess.Popen([engine, '--listen', f'127.0.0.1:{port}',
                                  '--control-listen', f'127.0.0.1:{control}', '--upstream', '127.0.0.1:53',
                                  '--address', 'insert.example=192.0.2.42', '--address', 'skip.example=192.0.2.43',
                                  '--nftset', 'insert.example=4,inet,dwrt_test,answers'], stderr=subprocess.PIPE)
        banner = child.stderr.readline()
        assert b'listening' in banner, banner
        assert ask(port, '127.0.0.1', 'skip.example')[-1] == 43
        assert ask(port, '127.0.0.1', 'insert.example')[-1] == 42
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            view = json.loads(config(['-j', 'list', 'set', 'inet', 'dwrt_test', 'answers']))
            sets = [item['set'] for item in view['nftables'] if 'set' in item]
            if sets and sets[0].get('elem'):
                break
            time.sleep(0.04)
        assert sets[0]['elem'][0]['elem']['val'] == '192.0.2.42'
        assert len(sets[0]['elem']) == 1
        assert get(control, '/v1/audit')['firewall']['errors'] == 0
    finally:
        if child is not None and child.poll() is None:
            child.terminate()
            child.wait(timeout=5)
        config(['delete', 'table', 'inet', 'dwrt_test'])
    print('PASS: DNS answer adds only the selected A record to a real timed nftables set')


if __name__ == '__main__':
    run(*sys.argv[1:])
