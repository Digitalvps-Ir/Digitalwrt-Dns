-- SPDX-License-Identifier: MIT
-- LuCI-authenticated, read-only bridge to the independent loopback engine.
module("luci.controller.digitalwrt_dns_api", package.seeall)

local http = require "luci.http"
local util = require "luci.util"

local routes = {
    status = "/v1/status",
    metrics = "/v1/metrics",
    upstreams = "/v1/upstreams",
    queries = "/v1/queries",
    domains = "/v1/top/domains",
    clients = "/v1/top/clients",
    hourly = "/v1/stats/hourly",
    daily = "/v1/stats/daily",
}

function read(kind)
    local code, reason, body
    if http.getenv("REQUEST_METHOD") ~= "GET" then
        code, reason, body = 405, "Method Not Allowed", '{"error":"method_not_allowed"}'
    else
        local path = routes[kind]
        if not path then
            code, reason, body = 404, "Not Found", '{"error":"not_found"}'
        else
            -- path is selected only from the fixed table; no request bytes enter a shell.
            body = util.exec("/usr/bin/timeout 2 /usr/sbin/wget -qO- -T 1 http://127.0.0.1:16081" .. path .. " 2>/dev/null")
            if not body or body == "" or #body > 65536 then
                code, reason, body = 503, "Service Unavailable", '{"error":"engine_offline"}'
            else
                code, reason = 200, "OK"
            end
        end
    end
    http.status(code, reason)
    http.header("Cache-Control", "no-store")
    http.header("X-Content-Type-Options", "nosniff")
    http.prepare_content("application/json")
    http.write(body)
end
