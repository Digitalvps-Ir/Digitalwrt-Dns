-- SPDX-License-Identifier: MIT
-- LuCI-authenticated bridge to the independent loopback engine.
module("luci.controller.digitalwrt_dns_api", package.seeall)

local http = require "luci.http"
local util = require "luci.util"
local json = require "luci.jsonc"
local config_path = "/etc/digitalwrt-dns/engine.conf"
local backup_path = "/root/digitalwrt-dns-cutover/engine-pre-ui-save.conf"
local lock_path = "/var/run/digitalwrt-dns-config-save.lock"

local routes = {
    status = "/v1/status",
    upstreams = "/v1/upstreams",
    queries = "/v1/queries",
    domains = "/v1/top/domains",
    clients = "/v1/top/clients",
    hourly = "/v1/stats/hourly",
    daily = "/v1/stats/daily",
    log = "/v1/log",
    audit = "/v1/audit",
}

local function respond(code, reason, body, content_type)
    http.status(code, reason)
    http.header("Cache-Control", "no-store")
    http.header("X-Content-Type-Options", "nosniff")
    http.prepare_content(content_type or "application/json")
    http.write(body)
end

local function file_read(path)
    local file = io.open(path, "rb")
    if not file then return nil end
    local data = file:read("*a")
    file:close()
    return data
end

local function file_write(path, data)
    local file = io.open(path, "wb")
    if not file then return false end
    local ok = file:write(data)
    local closed = file:close()
    return ok and closed
end

-- X28's managed DNS route is dnsmasq :53 -> engine :6053.
-- Both checks require a positive A reply. A restart or /health alone cannot
-- establish that the resolver is serving DNS.
local function dns_answer(port, question)
    local nixio = require "nixio"
    local socket = nixio.socket("inet", "dgram")
    if not socket then return false end
    local random = nixio.open("/dev/urandom", "r")
    local id = random and random:read(2)
    if random then random:close() end
    if not id or #id ~= 2 or not socket:setsockopt("socket", "sndtimeo", 1)
        or not socket:setsockopt("socket", "rcvtimeo", 2)
        or not socket:connect("127.0.0.1", port) then
        socket:close()
        return false
    end

    local packet = id .. string.char(1, 0, 0, 1, 0, 0, 0, 0, 0, 0) .. question
    local reply
    if socket:send(packet) == #packet then reply = socket:recv(4096) end
    socket:close()

    if type(reply) ~= "string" or #reply < 12 + #question or reply:sub(1, 2) ~= id then return false end
    local flags, result, qd_hi, qd_lo, an_hi, an_lo = reply:byte(3, 8)
    local answer_count = an_hi * 256 + an_lo
    if flags < 128 or flags % 128 >= 8 or math.floor(flags / 2) % 2 == 1 or result % 16 ~= 0 or qd_hi ~= 0 or qd_lo ~= 1
        or answer_count == 0 or reply:sub(13, 12 + #question):lower() ~= question then
        return false
    end

    local offset = 13 + #question
    for _ = 1, answer_count do
        local name_end = offset
        while true do
            local length = reply:byte(name_end)
            if not length then return false end
            if length == 0 then
                name_end = name_end + 1
                break
            elseif length >= 192 then
                name_end = name_end + 2
                break
            elseif length > 63 then
                return false
            end
            name_end = name_end + 1 + length
        end
        if #reply < name_end + 9 then return false end
        local type_hi, type_lo, class_hi, class_lo = reply:byte(name_end, name_end + 3)
        local size_hi, size_lo = reply:byte(name_end + 8, name_end + 9)
        local size = size_hi * 256 + size_lo
        offset = name_end + 10 + size
        if offset > #reply + 1 then return false end
        if type_hi == 0 and type_lo == 1 and class_hi == 0 and class_lo == 1 and size == 4 then return true end
    end
    return false
end

local function dns_route(port)
    local a_record = string.char(0, 0, 1, 0, 1)
    return dns_answer(port, string.char(7) .. "example" .. string.char(3) .. "com" .. a_record)
        or dns_answer(port, string.char(4) .. "iana" .. string.char(3) .. "org" .. a_record)
end

local function runtime_status()
    local running = os.execute("/etc/init.d/digitalwrt-dns status >/dev/null 2>&1") == 0
        and os.execute("/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 http://127.0.0.1:16081/health >/dev/null 2>&1") == 0
    if not running then return "engine_offline" end
    if not dns_route(6053) then return "engine_dns_failed" end
    if not dns_route(53) then return "client_dns_failed" end
    return nil
end

local function restart_and_verify()
    if os.execute("/etc/init.d/digitalwrt-dns restart >/dev/null 2>&1") ~= 0 then return "restart_failed" end
    os.execute("/bin/sleep 1")
    return runtime_status()
end

local function config_read()
    if http.getenv("REQUEST_METHOD") ~= "GET" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    local contents = file_read(config_path)
    if not contents or #contents > 65536 then
        return respond(503, "Service Unavailable", '{"error":"config_unavailable"}')
    end
    return respond(200, "OK", json.stringify({ config = contents }))
end

local function config_save()
    if http.getenv("REQUEST_METHOD") ~= "POST" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    -- LuCI's session token is required in addition to the authenticated admin route.
    if not require("luci.dispatcher").test_post_security() then return end
    local contents = http.formvalue("config")
    local base = http.formvalue("base_config")
    if type(contents) ~= "string" or #contents < 1 or #contents > 65536 or contents:find("%z") then
        return respond(400, "Bad Request", '{"error":"invalid_config_size"}')
    end
    if os.execute("/bin/mkdir " .. lock_path .. " 2>/dev/null") ~= 0 then
        return respond(409, "Conflict", '{"error":"save_in_progress"}')
    end
    local function finish(code, reason, body)
        os.execute("/bin/rmdir " .. lock_path .. " 2>/dev/null")
        return respond(code, reason, body)
    end
    local previous = file_read(config_path)
    if not previous or #previous > 65536 then
        return finish(503, "Service Unavailable", '{"error":"backup_failed"}')
    end
    if previous == contents then
        return finish(200, "OK", '{"saved":true,"unchanged":true}')
    end
    if base ~= nil and base ~= previous then
        return finish(409, "Conflict", '{"error":"config_changed"}')
    end
    local temp = util.exec("/bin/mktemp /etc/digitalwrt-dns/.engine.XXXXXX 2>/dev/null")
    temp = temp and temp:match("^(/etc/digitalwrt%-dns/%.engine%.[%w]+)%s*$")
    if not temp or not file_write(temp, contents) then
        if temp then os.remove(temp) end
        return finish(503, "Service Unavailable", '{"error":"staging_failed"}')
    end
    os.execute("/bin/chmod 600 " .. temp)
    local check_output = util.exec("/usr/sbin/digitalwrt-dns-engine --check-config --config " .. temp .. " 2>&1")
    if not check_output or not check_output:match("^configuration valid%s*$") then
        os.remove(temp)
        local detail = (check_output or "validation command failed"):gsub("[%z\1-\31]", " "):sub(1, 512)
        return finish(422, "Unprocessable Entity", json.stringify({ error = "config_validation_failed", detail = detail }))
    end
    if not file_write(backup_path, previous) or os.execute("/bin/chmod 600 " .. backup_path) ~= 0 then
        os.remove(temp)
        return finish(503, "Service Unavailable", '{"error":"backup_failed"}')
    end
    if not os.rename(temp, config_path) then
        os.remove(temp)
        return finish(503, "Service Unavailable", '{"error":"config_install_failed"}')
    end
    local failure = restart_and_verify()
    if failure then
        if not os.rename(backup_path, config_path) or restart_and_verify() then
            return finish(503, "Service Unavailable", json.stringify({ error = "rollback_failed", detail = failure }))
        end
        return finish(503, "Service Unavailable", json.stringify({ error = "dns_apply_rolled_back", detail = failure }))
    end
    return finish(200, "OK", '{"saved":true,"dns_verified":true}')
end

local function cache_flush()
    if http.getenv("REQUEST_METHOD") ~= "POST" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    if not require("luci.dispatcher").test_post_security() then return end
    local body = util.exec("/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 --post-data='' http://127.0.0.1:16081/v1/cache/flush 2>/dev/null")
    if not body or #body > 1024 then
        return respond(503, "Service Unavailable", '{"error":"engine_offline"}')
    end
    local result = json.parse(body)
    if type(result) ~= "table" or type(result.cleared) ~= "number" or result.error then
        return respond(503, "Service Unavailable", '{"error":"cache_flush_failed"}')
    end
    return respond(200, "OK", json.stringify({ cleared = result.cleared }))
end

local function log_clear()
    if http.getenv("REQUEST_METHOD") ~= "POST" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    if not require("luci.dispatcher").test_post_security() then return end
    local body = util.exec("/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 --post-data='' http://127.0.0.1:16081/v1/log/clear 2>/dev/null")
    if not body or #body > 1024 then
        return respond(503, "Service Unavailable", '{"error":"engine_offline"}')
    end
    local result = json.parse(body)
    if type(result) ~= "table" or type(result.cleared) ~= "number" or result.error then
        return respond(503, "Service Unavailable", '{"error":"log_clear_failed"}')
    end
    return respond(200, "OK", json.stringify({ cleared = result.cleared }))
end

local function metrics_body()
    local socket = require("nixio").socket("inet", "stream")
    if not socket then return nil end
    local function finish(value)
        socket:close()
        return value
    end
    if not socket:setsockopt("socket", "rcvtimeo", 1)
        or not socket:setsockopt("socket", "sndtimeo", 1)
        or not socket:connect("127.0.0.1", 16081) then
        return finish(nil)
    end
    local request = "GET /v1/metrics HTTP/1.0\r\n\r\n"
    if socket:send(request) ~= #request then return finish(nil) end

    local buffer, start, length = "", nil, nil
    while #buffer <= 8192 do
        if start then
            if #buffer - start + 1 >= length then
                return finish(buffer:sub(start, start + length - 1))
            end
        else
            local boundary, next_byte = buffer:find("\r\n\r\n", 1, true)
            if boundary then
                local header = buffer:sub(1, boundary - 1)
                length = tonumber(header:lower():match("\r\ncontent%-length:%s*(%d+)"))
                if not header:match("^HTTP/1%.[01] 200 ")
                    or not length or length < 1 or length > 4096 then
                    return finish(nil)
                end
                start = next_byte + 1
            elseif #buffer > 2048 then
                return finish(nil)
            end
        end
        if not start or #buffer - start + 1 < length then
            local chunk = socket:recv(2048)
            if not chunk or chunk == "" then return finish(nil) end
            buffer = buffer .. chunk
        end
    end
    return finish(nil)
end

local function metrics_read(export)
    if http.getenv("REQUEST_METHOD") ~= "GET" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    local body = metrics_body()
    if not body then
        return respond(503, "Service Unavailable", '{"error":"engine_offline"}')
    end
    if not export then return respond(200, "OK", body) end

    local result = json.parse(body)
    if type(result) ~= "table" then
        return respond(503, "Service Unavailable", '{"error":"engine_offline"}')
    end
    local lines = {}
    local function add(name, value, kind)
        if type(value) == "number" and value >= 0 and value < math.huge then
            lines[#lines + 1] = "# TYPE digitalwrt_dns_" .. name .. " " .. kind
            lines[#lines + 1] = "digitalwrt_dns_" .. name .. " " .. string.format("%.0f", value)
        end
    end
    add("queries_total", result.queries, "counter")
    add("completed_total", result.completed, "counter")
    add("cache_hits_total", result.cache_hits, "counter")
    add("failures_total", result.failures, "counter")
    add("blocked_total", result.blocked, "counter")
    add("average_duration_microseconds", result.average_duration_us, "gauge")
    local windows = result.request_windows
    if type(windows) == "table" and (windows.sampled_seconds or 0) > 0 then
        add("requests_last_second", windows.last_second, "gauge")
        add("requests_last_minute", windows.last_minute, "gauge")
        add("requests_last_hour", windows.last_hour, "gauge")
        add("requests_last_day", windows.last_day, "gauge")
    end
    http.header("Content-Disposition", 'attachment; filename="digitalwrt-dns.prom"')
    return respond(200, "OK", table.concat(lines, "\n") .. "\n", "text/plain; version=0.0.4; charset=utf-8")
end
function read(kind)
    if kind == 'metrics' then return metrics_read(false) end
    if kind == 'metrics-export' then return metrics_read(true) end
    if kind == "dns-check" then
        if http.getenv("REQUEST_METHOD") ~= "GET" then
            return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
        end
        local failure = runtime_status()
        if failure then
            return respond(503, "Service Unavailable", json.stringify({ error = failure }))
        end
        return respond(200, "OK", '{"dns_verified":true}')
    end
    if kind == "config" then return config_read() end
    if kind == "config-save" then return config_save() end
    if kind == "cache-flush" then return cache_flush() end
    if kind == "log-clear" then return log_clear() end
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
    return respond(code, reason, body)
end
