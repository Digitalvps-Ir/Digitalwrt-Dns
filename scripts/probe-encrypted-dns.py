#!/usr/bin/env python3
"""Read-only DoT/DoH wire-format probe with normal TLS verification."""

import http.client
import json
import socket
import ssl
import struct
import time


PROVIDERS = {
    "google": ("dns.google", "8.8.8.8", "/dns-query"),
    "cloudflare": ("one.one.one.one", "1.1.1.1", "/dns-query"),
    "digitaldns": ("dns.digitalvps.ir", "185.118.15.14", "/dns-query"),
}


class VerifiedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host: str, address: str):
        super().__init__(host, 443, timeout=5, context=ssl.create_default_context())
        self.address = address

    def connect(self) -> None:
        raw = socket.create_connection((self.address, self.port), timeout=self.timeout)
        self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def query() -> bytes:
    name = b"\x07example\x03com\x00"
    return struct.pack("!HHHHHH", 0xD017, 0x0100, 1, 0, 0, 0) + name + b"\x00\x01\x00\x01"


def check_reply(data: bytes) -> dict:
    if len(data) < 12:
        raise ValueError("short DNS reply")
    identity, flags, questions, answers, _, _ = struct.unpack_from("!HHHHHH", data)
    if identity != 0xD017 or not flags & 0x8000 or questions != 1:
        raise ValueError("DNS header or transaction ID mismatch")
    return {"rcode": flags & 15, "answers": answers, "bytes": len(data)}


def read_exact(connection: ssl.SSLSocket, length: int) -> bytes:
    data = bytearray()
    while len(data) < length:
        chunk = connection.recv(length - len(data))
        if not chunk:
            raise ConnectionError("connection closed before complete DNS reply")
        data.extend(chunk)
    return bytes(data)


def dot(host: str, address: str) -> dict:
    started = time.monotonic()
    context = ssl.create_default_context()
    with socket.create_connection((address, 853), timeout=5) as raw:
        raw.settimeout(5)
        with context.wrap_socket(raw, server_hostname=host) as connection:
            payload = query()
            connection.sendall(struct.pack("!H", len(payload)) + payload)
            size = struct.unpack("!H", read_exact(connection, 2))[0]
            result = check_reply(read_exact(connection, size))
            result["tls_version"] = connection.version()
    result["milliseconds"] = round((time.monotonic() - started) * 1000)
    return result


def doh(host: str, address: str, path: str) -> dict:
    started = time.monotonic()
    connection = VerifiedHTTPSConnection(host, address)
    try:
        connection.request("POST", path, body=query(), headers={
            "Content-Type": "application/dns-message",
            "Accept": "application/dns-message",
        })
        response = connection.getresponse()
        body = response.read(65_536)
        if response.status != 200:
            raise ValueError(f"HTTP {response.status}")
        if response.getheader("Content-Type", "").split(";", 1)[0].strip().lower() != "application/dns-message":
            raise ValueError("unexpected DoH content type")
        result = check_reply(body)
        result["milliseconds"] = round((time.monotonic() - started) * 1000)
        return result
    finally:
        connection.close()


def main() -> None:
    for provider, (host, address, path) in PROVIDERS.items():
        for transport, probe in (("dot", lambda: dot(host, address)),
                                 ("doh", lambda: doh(host, address, path))):
            try:
                result = {"provider": provider, "transport": transport, "ok": True, **probe()}
            except Exception as error:
                result = {"provider": provider, "transport": transport, "ok": False,
                          "error": f"{type(error).__name__}: {error}"}
            print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
