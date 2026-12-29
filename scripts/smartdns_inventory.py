#!/usr/bin/env python3
"""Inventory the pinned SmartDNS parser, LuCI form, API, and new engine.

This compares names and source locations. A name match is not proof of
behavioral parity; use the acceptance matrix for that determination.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CORE_CONFIG = Path("core/src/dns_conf/dns_conf.c")
LEGACY_LUCI = Path("core/package/luci/files/root/www/luci-static/resources/view/smartdns/smartdns.js")
LEGACY_API = Path("core/plugin/smartdns-ui/src/http_server_api.rs")
ENGINE = Path("engine/src/main.rs")


def rows(path: Path):
    return enumerate((ROOT / path).read_text(encoding="utf-8").splitlines(), 1)


def source(path: Path, line: int):
    return f"{path.as_posix()}:{line}"


def collect():
    directives = []
    for line, text in rows(CORE_CONFIG):
        match = re.search(r'\bCONF_\w+\("([^"]+)"', text)
        if match:
            directives.append({"name": match.group(1), "source": source(CORE_CONFIG, line)})

    forms = []
    section = "unknown"
    for line, text in rows(LEGACY_LUCI):
        match = re.search(r'\bs = m\.section\(form\.\w+,\s*["\']([^"\']+)["\']', text)
        if match:
            section = match.group(1)
        match = re.search(
            r'\b(?:o = s\.taboption|so = ss\.option)\('
            r'(?:["\']([^"\']+)["\'],\s*)?form\.\w+,\s*["\']([^"\']+)["\']',
            text,
        )
        if match:
            forms.append({
                "section": section,
                "tab": match.group(1) or "subsection",
                "key": match.group(2),
                "source": source(LEGACY_LUCI, line),
            })

    routes = []
    for line, text in rows(LEGACY_API):
        match = re.search(r'api\.register\(Method::(\w+),\s*"([^"]+)"', text)
        if match:
            routes.append({"method": match.group(1), "path": match.group(2), "source": source(LEGACY_API, line)})

    engine = []
    in_apply = False
    for line, text in rows(ENGINE):
        if "fn apply(&mut self, flag:" in text:
            in_apply = True
        elif in_apply and text.startswith("struct Entry"):
            break
        if in_apply:
            match = re.search(r'"--([a-z0-9-]+)"\s*=>', text)
            if match:
                engine.append({"name": match.group(1), "source": source(ENGINE, line)})

    return {
        "baseline": "Pinned SmartDNS core 9d5b8d3ca36084ddeff2a4edeb9a425d4e410bbf and paired LuCI/WebUI in this repository; not a claim about future upstream releases",
        "core_directives": directives,
        "luci_fields": forms,
        "web_api_routes": routes,
        "digitalwrt_engine_directives": engine,
        "counts": {
            "core_directives": len(directives),
            "luci_fields": len(forms),
            "web_api_routes": len(routes),
            "digitalwrt_engine_directives": len(engine),
        },
    }


if __name__ == "__main__":
    print(json.dumps(collect(), ensure_ascii=False, indent=2))
