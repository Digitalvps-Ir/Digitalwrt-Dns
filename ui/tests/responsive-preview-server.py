"""Serve the built static UI with synthetic DNS data for local layout checks only.

Run from the repository root with: python3 ui/tests/responsive-preview-server.py
This fixture does not connect to a router and must not be used for DNS testing.
"""

import json
import re
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parents[1] / "out"


class PreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/cache/domains":
            self.send_json({"domains": [
                {"id": index, "domain": f"long-service-{index}.subdomain.example.net",
                 "qtype": 1, "cached_time": int(time.time()), "ttl_remaining": 300}
                for index in range(1, 53)
            ]})
            return
        if path == "/api/stats/hourly-query-count":
            self.send_json({"hourly_query_count": [], "query_timestamp": int(time.time() * 1000)})
            return
        if path == "/api/stats/daily-query-count":
            self.send_json({"daily_query_count": [], "query_timestamp": int(time.time() * 1000)})
            return
        if path == "/api/stats/top/client":
            self.send_json({"client_top_list": []})
            return
        if path == "/api/stats/top/domain":
            self.send_json({"domain_top_list": []})
            return
        if path == "/api/upstream-server":
            server = {
                "host": "8.8.8.8", "ip": "8.8.8.8", "port": 53,
                "query_success_rate": 0, "server_type": "udp", "avg_time": 0,
                "status": "Unknown", "security": "Unknown",
                "total_query_count": 0, "total_query_recv_count": 0,
                "total_query_success": 0,
            }
            self.send_json({"upstream_server_list": [server, {**server, "host": "1.1.1.1", "ip": "1.1.1.1"}]})
            return
        if path == "/api/domain":
            now = int(time.time() * 1000)
            self.send_json({"domain_list": [
                {"id": 1, "client": "127.0.0.1", "domain": "api.github.com", "domain_group": "",
                 "domain_type": 28, "is_blocked": False, "ping_time": -1, "query_time": 0,
                 "reply_code": 0, "timestamp": now},
                {"id": 2, "client": "127.0.0.1", "domain": "google.com", "domain_group": "",
                 "domain_type": 11, "is_blocked": False, "ping_time": -1, "query_time": 1,
                 "reply_code": 0, "timestamp": now},
            ], "total_page": 1, "total_count": 2})
            return
        if path == "/api/client":
            self.send_json({"client_list": [
                {"id": 1, "client_ip": "127.0.0.1", "mac": "00:00:00:00:00:00",
                 "hostname": "", "last_query_timestamp": int(time.time() * 1000)},
            ], "total_count": 1})
            return
        if path == "/preview/embed":
            body = b'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100%;height:100vh;border:0}</style><iframe src="/dashboard/clients" title="Embedded DigitalWRT DNS"></iframe>'
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/preview/luci-tabs":
            bridge = (ROOT.parents[1] / "luci" / "smartdns_x28_full.js").read_text()
            match = re.search(r"style\.textContent = \[(.*?)\]\.join\(' '\);", bridge, re.S)
            if not match:
                self.send_error(500, "Bridge styles not found")
                return
            bridge_css = " ".join(re.findall(r"'([^']*)'", match.group(1)))
            tabs = "".join(f"<li><a href='#'>{label}</a></li>" for label in (
                "General Settings", "Advanced Settings", "Second Server Settings",
                "DNS64 Server Settings", "Download Files Setting", "Proxy Server Settings", "Custom Settings",
            ))
            html = f"""<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'>
<style>body{{margin:0;padding:16px;font:14px sans-serif}}#view{{max-width:100%}}.cbi-tabmenu{{display:flex;flex-wrap:nowrap;overflow-x:auto;gap:4px;padding:0;list-style:none}}.cbi-tabmenu>li{{flex:none}}.cbi-tabmenu a{{display:block;padding:6px 14px;text-decoration:none;background:#eef;color:#334}}</style>
<style>{bridge_css}</style><div id='view'><div id='digitalwrt_full_dashboard'></div><ul class='cbi-tabmenu'>{tabs}</ul></div>"""
            body = html.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path.startswith("/api/"):
            self.send_json({})
            return
        if path in ("/dashboard", "/dashboard/query-log", "/dashboard/upstream-servers", "/dashboard/clients"):
            self.path = f"{path}.html"
        super().do_GET()

    def send_json(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if not ROOT.joinpath("index.html").exists():
        raise SystemExit("Build the UI before starting the preview fixture")
    ThreadingHTTPServer(("0.0.0.0", 8765), PreviewHandler).serve_forever()
