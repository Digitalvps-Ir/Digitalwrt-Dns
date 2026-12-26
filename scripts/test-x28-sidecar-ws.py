#!/usr/bin/env python3
"""Check the loopback-only X28 probe terminal without saving credentials."""

import base64
import getpass
import json
import os
import socket
import sys
import urllib.request


HOST = "127.0.0.1"
PORT = int(os.environ.get("DWRT_PROBE_PORT", "16080"))
BASE = f"http://{HOST}:{PORT}"


def handshake(token: str, origin: str) -> tuple[int, bytes]:
    key = base64.b64encode(os.urandom(16)).decode("ascii")
    request = (
        "GET /api/tool/term HTTP/1.1\r\n"
        f"Host: {HOST}:{PORT}\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\n"
        "Sec-WebSocket-Version: 13\r\n"
        f"Origin: {origin}\r\n"
        f"Authorization: Bearer {token}\r\n\r\n"
    ).encode("ascii")
    with socket.create_connection((HOST, PORT), timeout=5) as conn:
        conn.settimeout(5)
        conn.sendall(request)
        stream = conn.makefile("rb")
        status = stream.readline().decode("ascii", errors="replace")
        while stream.readline() not in (b"\r\n", b"\n", b""):
            pass
        code = int(status.split()[1])
        if code != 101:
            return code, b""
        first = stream.read(2)
        if len(first) != 2:
            return code, b""
        length = first[1] & 127
        if length == 126:
            length = int.from_bytes(stream.read(2), "big")
        elif length == 127:
            length = int.from_bytes(stream.read(8), "big")
        if length > 16384:
            raise RuntimeError("Unexpected oversized terminal frame")
        return code, stream.read(length)


def main() -> None:
    password = getpass.getpass("Loopback probe API password: ")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    body = json.dumps({"username": "admin", "password": password}).encode()
    req = urllib.request.Request(
        BASE + "/api/auth/login", data=body,
        headers={"Content-Type": "application/json"}, method="POST",
    )
    with opener.open(req, timeout=5) as response:
        token = json.load(response)["token"]
    del password

    bad_code, _ = handshake(token, "http://wrong.invalid")
    if bad_code != 403:
        raise RuntimeError(f"Foreign Origin returned {bad_code}, expected 403")
    good_code, frame = handshake(token, BASE)
    if good_code != 101:
        raise RuntimeError(f"Same-origin terminal returned {good_code}, expected 101")
    if not frame or frame[0] != 0:
        raise RuntimeError("No PTY output frame after terminal upgrade")
    print("PASS: foreign Origin rejected; authenticated terminal upgraded; PTY output received")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"FAIL: {error}", file=sys.stderr)
        raise SystemExit(1)
