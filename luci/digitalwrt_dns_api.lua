-- SPDX-License-Identifier: MIT
-- LuCI-authenticated bridge to the independent loopback engine.
module("luci.controller.digitalwrt_dns_api", package.seeall)

local http = require "luci.http"
local util = require "luci.util"
local json = require "luci.jsonc"
local config_path = "/etc/digitalwrt-dns/engine.conf"
local backup_path = "/root/digitalwrt-dns-cutover/engine-pre-ui-save.conf"
local lock_path = "/var/run/digitalwrt-dns-config-save.lock"
local terminal_lock = "/var/run/digitalwrt-dns-command.lock"

local routes = {
    status = "/v1/status",
    metrics = "/v1/metrics",
    upstreams = "/v1/upstreams",
    queries = "/v1/queries",
    domains = "/v1/top/domains",
    clients = "/v1/top/clients",
    hourly = "/v1/stats/hourly",
    daily = "/v1/stats/daily",
    log = "/v1/log",
    audit = "/v1/audit",
}

local function respond(code, reason, body)
    http.status(code, reason)
    http.header("Cache-Control", "no-store")
    http.header("X-Content-Type-Options", "nosniff")
    http.prepare_content("application/json")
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
    -- LuCI's session token is required in addition to the authenticated admin route.
    if not require("luci.dispatcher").test_post_security() then return end
    local contents = http.formvalue("config")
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
    if not previous or not file_write(backup_path, previous) then
        return finish(503, "Service Unavailable", '{"error":"backup_failed"}')
    end
    os.execute("/bin/chmod 600 " .. backup_path)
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
    if not os.rename(temp, config_path) then
        os.remove(temp)
        return finish(503, "Service Unavailable", '{"error":"config_install_failed"}')
    end
    os.execute("/etc/init.d/digitalwrt-dns restart >/dev/null 2>&1")
    os.execute("/bin/sleep 1")
    local healthy = os.execute("/etc/init.d/digitalwrt-dns status >/dev/null 2>&1") == 0
        and os.execute("/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 http://127.0.0.1:16081/health >/dev/null 2>&1") == 0
    if not healthy then
        if not os.rename(backup_path, config_path) then
            return finish(503, "Service Unavailable", '{"error":"rollback_failed"}')
        end
        os.execute("/etc/init.d/digitalwrt-dns restart >/dev/null 2>&1")
        return finish(503, "Service Unavailable", '{"error":"restart_failed_rolled_back"}')
    end
    return finish(200, "OK", '{"saved":true}')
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

local function terminal_run()
    if http.getenv("REQUEST_METHOD") ~= "POST" then
        return respond(405, "Method Not Allowed", '{"error":"method_not_allowed"}')
    end
    if not require("luci.dispatcher").test_post_security() then return end
    local command = http.formvalue("command")
    if type(command) ~= "string" or #command < 1 or #command > 2048 or command:find("%z") then
        return respond(400, "Bad Request", '{"error":"invalid_command_size"}')
    end
    if os.execute("/bin/mkdir " .. terminal_lock .. " 2>/dev/null") ~= 0 then
        return respond(409, "Conflict", '{"error":"command_in_progress"}')
    end
    local function finish(code, reason, body)
        os.execute("/bin/rmdir " .. terminal_lock .. " 2>/dev/null")
        return respond(code, reason, body)
    end
    local temp = util.exec("/bin/mktemp /tmp/.digitalwrt-command.XXXXXX 2>/dev/null")
    temp = temp and temp:match("^(/tmp/%.digitalwrt%-command%.[%w]+)%s*$")
    if not temp or not file_write(temp, command .. "\n") then
        if temp then os.remove(temp) end
        return finish(503, "Service Unavailable", '{"error":"command_staging_failed"}')
    end
    os.execute("/bin/chmod 600 " .. temp)
    local output = util.exec("/usr/bin/timeout 15 /bin/sh " .. temp .. " 2>&1 | /usr/bin/timeout 17 /usr/bin/head -c 16384")
    os.remove(temp)
    if type(output) ~= "string" then
        return finish(503, "Service Unavailable", '{"error":"command_failed"}')
    end
    local truncated = #output >= 16384
    output = output:gsub("[%z\1-\8\11\12\14-\31]", "")
    local ok, body = pcall(json.stringify, { output = output, truncated = truncated })
    if not ok or not body then
        return finish(503, "Service Unavailable", '{"error":"command_output_invalid"}')
    end
    return finish(200, "OK", body)
end

function read(kind)
    if kind == "config" then return config_read() end
    if kind == "config-save" then return config_save() end
    if kind == "cache-flush" then return cache_flush() end
    if kind == "log-clear" then return log_clear() end
    if kind == "terminal" then return terminal_run() end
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
