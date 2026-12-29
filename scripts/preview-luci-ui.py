#!/usr/bin/env python3
"""Serve the static LuCI build with synthetic, read-only API data on localhost.

This is for visual QA only. It never contacts or changes a router.
"""

import argparse
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


CONFIG = """listen 127.0.0.1:6053
listen-extra 192.168.70.1:6053
upstream 8.8.8.8:53
upstream 1.1.1.1:53
workers 2
cache-entries 4096
timeout-ms 3000
control-listen 127.0.0.1:16081
"""


class PreviewHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/luci-preview":
            body = b'''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DigitalWRT DNS local iframe preview</title>
<style>body{margin:0;background:#e9eef6}iframe{display:block;width:100%;height:320px;border:0}</style>
<iframe id="panel" title="Local DigitalWRT DNS preview" src="/digitalwrt-dns-ui/engine/settings/"></iframe>
<output id="height">320</output>
<script>
const panel = document.getElementById('panel');
let reports = 0;
addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== panel.contentWindow || event.data.kind !== 'digitalwrt-height') return;
  document.documentElement.dataset.reportCount = String(++reports);
  const height = Number(event.data.height);
  if (Number.isFinite(height) && height >= 260 && height <= 20000 && Math.abs(panel.offsetHeight - height) > 4) {
    panel.style.height = Math.ceil(height) + 'px';
    document.getElementById('height').textContent = String(Math.ceil(height));
  }
});
</script>'''
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        prefix = "/cgi-bin/luci/admin/services/digitalwrt-dns-api/"
        if path.startswith(prefix):
            kind = path[len(prefix):]
            data = {
                "status": {"version": "preview-only", "uptime_seconds": 3600,
                           "queries": 1821, "cache_hits": 607, "failures": 0,
                           "cache_entries": 412},
                "config": {"config": CONFIG},
                "metrics": {"queries": 1821, "completed": 1821,
                            "cache_hits": 607, "blocked": 0, "failures": 0,
                            "average_duration_us": 1100,
                            "cache_hit_rate_basis_points": 3333},
                "domains": {"domains": []},
                "clients": {"clients": []},
                "hourly": {"hourly": []},
                "daily": {"daily": []},
                "upstreams": {"upstreams": []},
                "queries": {"queries": []},
                "log": {"events": []},
            }.get(kind)
            if data is None:
                self.send_error(404)
                return
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def do_POST(self):
        self.send_error(405, "Visual preview is read-only")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ui-out", type=Path, default=Path(__file__).resolve().parents[1] / "ui/out")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    root = args.ui_out.resolve()
    if not (root / "engine/settings/index.html").exists():
        parser.error("Build the LuCI UI before starting the preview")
    import os
    preview_root = Path("/tmp/digitalwrt-luci-preview")
    preview_root.mkdir(exist_ok=True)
    link = preview_root / "digitalwrt-dns-ui"
    if link.is_symlink():
        link.unlink()
    elif link.exists():
        parser.error(f"Preview path is occupied: {link}")
    link.symlink_to(root, target_is_directory=True)
    os.chdir(preview_root)
    print(f"Read-only visual preview: http://127.0.0.1:{args.port}/digitalwrt-dns-ui/engine/settings/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), PreviewHandler).serve_forever()


if __name__ == "__main__":
    main()
