#!/usr/bin/env python3
"""Start the cross-built resolver and API in QEMU without touching a router."""

import argparse
import socket
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


def free_port(kind):
    with socket.socket(socket.AF_INET, kind) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("sdk_root", type=Path, help="SDK root-armsr sysroot")
    parser.add_argument("resolver", type=Path)
    parser.add_argument("plugin", type=Path)
    args = parser.parse_args()
    dns_port = free_port(socket.SOCK_DGRAM)
    api_port = free_port(socket.SOCK_STREAM)

    with tempfile.TemporaryDirectory(prefix="digitalwrt-x28-qemu-") as temp:
        temp_path = Path(temp)
        config = temp_path / "smartdns.conf"
        log_path = temp_path / "smartdns.log"
        config.write_text(
            f"bind 127.0.0.1:{dns_port}\n"
            "server 1.1.1.1\n"
            "address /smoke.invalid/192.0.2.1\n"
            "log-level info\n"
            "log-console yes\n"
            f"data-dir {temp_path}\n"
            f"plugin {args.plugin.resolve()}\n"
            f"smartdns-ui.ip http://127.0.0.1:{api_port}\n",
            encoding="utf-8",
        )
        with log_path.open("w+") as log:
            process = subprocess.Popen(
                [
                    "qemu-aarch64", "-L", str(args.sdk_root.resolve()),
                    str(args.resolver.resolve()), "-f", "-x", "-c", str(config),
                    "-p", "-",
                ],
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            try:
                deadline = time.monotonic() + 15
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        break
                    try:
                        with urllib.request.urlopen(
                            f"http://127.0.0.1:{api_port}/api/server/version", timeout=1
                        ) as response:
                            if response.status == 200 and response.read():
                                break
                    except (OSError, urllib.error.URLError):
                        time.sleep(0.2)
                else:
                    raise RuntimeError("API did not start within 15 seconds")
                if process.poll() is not None:
                    raise RuntimeError(f"resolver exited with {process.returncode}")
                question = b"\x05smoke\x07invalid\x00" + struct.pack("!HH", 1, 1)
                packet = struct.pack("!HHHHHH", 0xD17D, 0x0100, 1, 0, 0, 0) + question
                with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as dns:
                    dns.settimeout(3)
                    dns.sendto(packet, ("127.0.0.1", dns_port))
                    answer, _ = dns.recvfrom(4096)
                if (
                    answer[:2] != packet[:2]
                    or len(answer) < 12
                    or struct.unpack("!H", answer[6:8])[0] < 1
                    or b"\xc0\x00\x02\x01" not in answer
                ):
                    raise RuntimeError("local DNS override did not return 192.0.2.1")
                try:
                    urllib.request.urlopen(
                        f"http://127.0.0.1:{api_port}/api/digitalwrt/info", timeout=2
                    )
                    raise RuntimeError("protected API accepted an unauthenticated request")
                except urllib.error.HTTPError as error:
                    if error.code not in (401, 403):
                        raise RuntimeError(f"protected API returned HTTP {error.code}") from error
                try:
                    urllib.request.urlopen(
                        f"http://127.0.0.1:{api_port}/api/tool/term", timeout=2
                    )
                    raise RuntimeError("command terminal endpoint remains available")
                except urllib.error.HTTPError as error:
                    if error.code != 404:
                        raise RuntimeError(f"removed terminal returned HTTP {error.code}") from error
                print("PASS: ARM64 DNS and API; anonymous access rejected; command terminal absent")
            except Exception:
                log.flush()
                log.seek(0)
                print("Recent resolver log:\n" + "".join(log.readlines()[-20:]))
                raise
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)


if __name__ == "__main__":
    main()
