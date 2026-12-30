#!/usr/bin/env python3
"""Paced UDP DNS acceptance probe for a single authorized resolver."""

import argparse
import math
import select
import socket
import struct
import time


def measure(host, port, domain, duration, rate):
    labels = b"".join(bytes([len(label)]) + label.encode("ascii") for label in domain.split("."))
    question = b"\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00" + labels + b"\x00\x00\x01\x00\x01"
    latencies = []
    pending = {}
    expired = bad = sent = 0
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
        client.connect((host, port))
        start = time.monotonic()
        finish = start + duration
        next_send = start
        while pending or next_send < finish:
            now = time.monotonic()
            if now >= next_send and next_send < finish and len(pending) < 128:
                transaction = sent % 65536
                if transaction in pending:
                    raise RuntimeError("DNS transaction still outstanding")
                client.send(struct.pack("!H", transaction) + question)
                sent += 1
                pending[transaction] = now
                next_send = max(now, next_send) + 1 / rate
            while pending and now - next(iter(pending.values())) >= 1:
                del pending[next(iter(pending))]
                expired += 1
            if not pending and next_send >= finish:
                break
            wait = 0.02 if next_send >= finish else max(0, min(0.02, next_send - now))
            if select.select([client], [], [], wait)[0]:
                data = client.recv(4096)
                received = time.monotonic()
                if len(data) < 12:
                    continue
                transaction = struct.unpack_from("!H", data)[0]
                started = pending.pop(transaction, None)
                if started is None:
                    continue
                if data[2] & 0x82 != 0x80 or data[3] & 15 or data[6:8] == b"\0\0":
                    bad += 1
                else:
                    latencies.append((received - started) * 1000)
    latencies.sort()

    def percentile(p):
        return latencies[max(0, math.ceil(len(latencies) * p) - 1)] if latencies else math.nan

    print(f"duration_s={duration} target_qps={rate} sent={sent} ok={len(latencies)} "
          f"timeouts={expired} bad={bad} p50_ms={percentile(.5):.3f} "
          f"p95_ms={percentile(.95):.3f} p99_ms={percentile(.99):.3f}")
    return int(expired + bad != 0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--port", type=int, default=53)
    parser.add_argument("--domain", default="example.org")
    parser.add_argument("--duration", type=int, default=120, choices=range(5, 1801), metavar="5..1800")
    parser.add_argument("--rate", type=int, default=100, choices=range(1, 251), metavar="1..250")
    args = parser.parse_args()
    raise SystemExit(measure(args.host, args.port, args.domain, args.duration, args.rate))
