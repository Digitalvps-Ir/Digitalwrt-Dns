-- SPDX-License-Identifier: MIT
-- Pure Lua mocks: this test never opens or changes the real router config.
local source = arg[1] or "luci/digitalwrt_dns_api.lua"
local config_path = "/etc/digitalwrt-dns/engine.conf"
local backup_path = "/root/digitalwrt-dns-cutover/engine-pre-ui-save.conf"
local temp_path = "/etc/digitalwrt-dns/.engine.ABC123"
local base_config = "upstream 1.1.1.1:53\n"
local files = { [config_path] = base_config }
local response, commands = {}, {}
local snapshot
local allowed, candidate, fail_check, fail_lock = true, "upstream 8.8.8.8:53\n", false, false
local method, failed_port, failed_health, failure_kind, fail_rollback = "POST", nil, false, nil, false
local probed = {}

io.open = function(path, mode)
    if mode == "rb" then
        if not files[path] then return nil end
        return { read = function() return files[path] end, close = function() return true end }
    end
    assert(mode == "wb")
    return {
        write = function(_, value) files[path] = value; return true end,
        close = function() return true end,
    }
end
os.rename = function(from, to)
    if not files[from] or (fail_rollback and from == backup_path) then return nil end
    files[to], files[from] = files[from], nil
    return true
end
os.remove = function(path) files[path] = nil; return true end
os.execute = function(command)
    commands[#commands + 1] = command
    if fail_lock and command:find("config-save.lock", 1, true) and command:find("mkdir", 1, true) then return 1 end
    if fail_check and command:find("--check-config", 1, true) then return 1 end
    if failed_health and files[config_path] == candidate and command:find(" status ", 1, true) then return 1 end
    return 0
end
package.preload["luci.http"] = function()
    return {
        getenv = function() return method end,
        formvalue = function(name)
            if name == "config" then return candidate end
            if name == "base_config" then return snapshot end
        end,
        status = function(code) response.code = code end,
        header = function() end,
        prepare_content = function() end,
        write = function(body) response.body = body end,
    }
end
package.preload["luci.util"] = function()
    return { exec = function(command)
        if command:find("mktemp", 1, true) then return temp_path .. "\n" end
        if command:find("--check-config", 1, true) then
            return fail_check and "Error: invalid upstream address\n" or "configuration valid\n"
        end
        error("unexpected command: " .. command)
    end }
end
package.preload["luci.jsonc"] = function()
    return { stringify = function(value)
        if value.detail then return '{"error":"' .. value.error .. '","detail":"' .. value.detail .. '"}' end
        if value.error then return '{"error":"' .. value.error .. '"}' end
        return "{}"
    end }
end
package.preload["luci.dispatcher"] = function()
    return { test_post_security = function() return allowed end }
end

package.preload["nixio"] = function()
    return {
        open = function(path)
            assert(path == "/dev/urandom")
            return { read = function() return "ID" end, close = function() end }
        end,
        socket = function(family, kind)
            assert(family == "inet" and kind == "dgram")
            local port, packet
            return {
                setsockopt = function() return true end,
                connect = function(_, addr, value)
                    assert(addr == "127.0.0.1")
                    port = value
                    return true
                end,
                send = function(_, value) packet = value; return #value end,
                recv = function()
                    probed[#probed + 1] = port
                    local wire = string.char
                    if files[config_path] == candidate and port == failed_port then
                        if failure_kind == "timeout" then return nil end
                        if failure_kind == "refused" then return "ID" .. wire(129, 5, 0, 1, 0, 0, 0, 0, 0, 0) .. packet:sub(13) end
                        if failure_kind == "wrong_id" then return "NO" .. wire(129, 128, 0, 1, 0, 0, 0, 0, 0, 0) .. packet:sub(13) end
                        if failure_kind == "short_answer" then return "ID" .. wire(129, 128, 0, 1, 0, 1, 0, 0, 0, 0) .. packet:sub(13) .. wire(192, 12) end
                    end
                    return "ID" .. wire(129, 128, 0, 1, 0, 1, 0, 0, 0, 0) .. packet:sub(13)
                        .. wire(192, 12, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, 192, 0, 2, 1)
                end,
                close = function() end,
            }
        end,
    }
end

assert(loadfile(source))()
local controller = assert(package.loaded["luci.controller.digitalwrt_dns_api"])

allowed = false
controller.read("config-save")
assert(response.code == nil and files[config_path] == "upstream 1.1.1.1:53\n")

allowed, response, snapshot = true, {}, "outdated"
controller.read("config-save")
assert(response.code == 409 and response.body:find("config_changed", 1, true))
assert(files[config_path] == base_config)
response, snapshot = {}, base_config
controller.read("config-save")
assert(response.code == 200 and files[config_path] == candidate)
assert(files[backup_path] == "upstream 1.1.1.1:53\n")
assert(commands[#commands]:find("rmdir", 1, true))

snapshot = nil
response, fail_lock = {}, true
controller.read("config-save")
assert(response.code == 409 and response.body:find("save_in_progress", 1, true))
assert(files[config_path] == candidate)
fail_lock = false

response, fail_check, candidate = {}, true, "upstream invalid\n"
controller.read("config-save")
assert(response.code == 422 and files[config_path] == "upstream 8.8.8.8:53\n")
assert(response.body:find("invalid upstream address", 1, true))

response, fail_check, failed_health, candidate = {}, false, true, "upstream 9.9.9.9:53\n"
controller.read("config-save")
assert(response.code == 503 and files[config_path] == "upstream 8.8.8.8:53\n")
assert(response.body:find("dns_apply_rolled_back", 1, true) and response.body:find("engine_offline", 1, true))
assert(commands[#commands]:find("rmdir", 1, true))
failed_health = false

for _, case in ipairs({
    {6053, "timeout", "engine_dns_failed"},
    {6053, "wrong_id", "engine_dns_failed"},
    {6053, "short_answer", "engine_dns_failed"},
    {53, "refused", "client_dns_failed"},
}) do
    response, probed, failed_port, failure_kind = {}, {}, case[1], case[2]
    controller.read("config-save")
    assert(response.code == 503 and files[config_path] == "upstream 8.8.8.8:53\n")
    assert(response.body:find("dns_apply_rolled_back", 1, true) and response.body:find(case[3], 1, true))
    assert(probed[1] == 6053 and probed[#probed] == 53)
end

response, failed_port, commands, candidate = {}, nil, {}, files[config_path]
controller.read("config-save")
assert(response.code == 200 and response.body:find("unchanged", 1, true))
assert(#commands == 2)

method, response, probed = "GET", {}, {}
controller.read("dns-check")
assert(response.code == 200 and probed[1] == 6053 and probed[2] == 53)
response = {}
controller.read("config-save")
assert(response.code == 405)

response, method, failed_port, failure_kind, fail_rollback = {}, "POST", 6053, "timeout", true
candidate = base_config
controller.read("config-save")
assert(response.code == 503 and response.body:find("rollback_failed", 1, true))
response, failed_port, fail_rollback = {}, nil, false
candidate = base_config .. "txt-record fixture.test=v=spf1 -all\n" ..
    "srv-record _sip._tcp.fixture.test=10,5,5060,sip.fixture.test\n"
controller.read("config-save")
assert(response.code == 200 and files[config_path] == candidate)
print("luci-config-save: auth, validation, path verification, DNS failures and rollback passed")
