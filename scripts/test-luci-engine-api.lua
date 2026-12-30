-- SPDX-License-Identifier: MIT
-- Run with Lua 5.1, including on the X28: lua test-luci-engine-api.lua [controller]
local source = arg[1] or "luci/digitalwrt_dns_api.lua"
local response = {}
local method = "GET"
local command
local upstream_body = '{"ok":true}'
local allow_post = false
local submitted_command = ""
local staged = false
local staged_path = "/tmp/.digitalwrt-command.MOCKTEST"

io.open = function(path, mode)
    if path == "/etc/digitalwrt-dns/engine.conf" and mode == "rb" then
        return { read = function() return "upstream 192.0.2.1:53\n" end, close = function() return true end }
    end
    assert(path == staged_path)
    if mode == "rb" then return staged and {} or nil end
    assert(mode == "wb")
    staged = true
    return { write = function() return true end, close = function() return true end }
end
os.execute = function() return 0 end
os.remove = function(path) assert(path == staged_path); staged = false end

package.preload["luci.http"] = function()
    return {
        getenv = function(name)
            assert(name == "REQUEST_METHOD")
            return method
        end,
        formvalue = function(name)
            assert(name == "command")
            return submitted_command
        end,
        status = function(code, reason)
            response.code, response.reason = code, reason
        end,
        header = function(name, value)
            response[name] = value
        end,
        prepare_content = function(value)
            response.content_type = value
        end,
        write = function(value)
            response.body = value
        end,
    }
end
package.preload["luci.util"] = function()
    return {
        exec = function(value)
            command = value
            if value:find("^/bin/mktemp /tmp/%.digitalwrt%-command%.") then
                return "/tmp/.digitalwrt-command.MOCKTEST\n"
            end
            if value:find("^/usr/bin/timeout 15 /bin/sh /tmp/%.digitalwrt%-command%.") then
                return "mock command output"
            end
            return upstream_body
        end,
    }
end
package.preload["luci.dispatcher"] = function()
    return { test_post_security = function() return allow_post end }
end
package.preload["luci.jsonc"] = function()
    return {
        parse = function(value)
            if value == '{"cleared":3}' then return { cleared = 3 } end
            return nil
        end,
        stringify = function(value)
            if value.cleared then return '{"cleared":' .. value.cleared .. '}' end
            if value.output then return '{"output":"' .. value.output .. '","truncated":false}' end
            return '{"config":"mock"}'
        end,
    }
end

assert(loadfile(source))()
local controller = assert(package.loaded["luci.controller.digitalwrt_dns_api"])

local paths = {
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
for kind, path in pairs(paths) do
    response, command = {}, nil
    controller.read(kind)
    assert(response.code == 200 and response.body == upstream_body)
    assert(response.content_type == "application/json")
    assert(response["Cache-Control"] == "no-store")
    assert(response["X-Content-Type-Options"] == "nosniff")
    assert(command == "/usr/bin/timeout 2 /usr/sbin/wget -qO- -T 1 http://127.0.0.1:16081" .. path .. " 2>/dev/null")
end

response, command = {}, nil
controller.read("../../etc/passwd")
assert(response.code == 404 and command == nil)
response, command = {}, nil
controller.read("config")
assert(response.code == 200 and response.content_type == "application/json")
assert(response.body:find('"config"', 1, true))
assert(command == nil)
response, command = {}, nil
controller.read("config-save")
assert(response.code == nil and command == nil)
response, command = {}, nil
controller.read("cache-flush")
assert(response.code == 405 and command == nil)
response, command = {}, nil
controller.read("log-clear")
assert(response.code == 405 and command == nil)
method, response, command = "POST", {}, nil
controller.read("cache-flush")
assert(response.code == nil and command == nil)
response, command = {}, nil
controller.read("log-clear")
assert(response.code == nil and command == nil)
response, command, upstream_body, allow_post = {}, nil, '{"cleared":3}', true
controller.read("cache-flush")
assert(response.code == 200 and response.body == '{"cleared":3}')
assert(command == "/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 --post-data='' http://127.0.0.1:16081/v1/cache/flush 2>/dev/null")
response, command = {}, nil
controller.read("log-clear")
assert(response.code == 200 and response.body == '{"cleared":3}')
assert(command == "/usr/bin/timeout 3 /usr/sbin/wget -qO- -T 2 --post-data='' http://127.0.0.1:16081/v1/log/clear 2>/dev/null")
allow_post = false
method, response, command = "GET", {}, nil
controller.read("terminal")
assert(response.code == 405 and command == nil)
method, response, command = "POST", {}, nil
controller.read("terminal")
assert(response.code == nil and command == nil)
allow_post, response, submitted_command = true, {}, ""
controller.read("terminal")
assert(response.code == 400 and response.body == '{"error":"invalid_command_size"}')
response, command, submitted_command = {}, nil, "id -un"
controller.read("terminal")
assert(response.code == 200 and response.body == '{"output":"mock command output","truncated":false}')
assert(command == "/usr/bin/timeout 15 /bin/sh /tmp/.digitalwrt-command.MOCKTEST 2>&1 | /usr/bin/timeout 17 /usr/bin/head -c 16384")
assert(io.open("/tmp/.digitalwrt-command.MOCKTEST", "rb") == nil)
allow_post = false
method, response, command = "POST", {}, nil
controller.read("status")
assert(response.code == 405 and command == nil)
method, response, upstream_body = "GET", {}, ""
controller.read("status")
assert(response.code == 503 and response.body == '{"error":"engine_offline"}')
response, upstream_body = {}, string.rep("x", 65537)
controller.read("status")
assert(response.code == 503)
print("luci-engine-api: 10 data routes, config read, cache/log controls and bounded terminal CSRF/method checks passed")
