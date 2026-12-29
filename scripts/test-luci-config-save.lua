-- SPDX-License-Identifier: MIT
-- Pure Lua mocks: this test never opens or changes the real router config.
local source = arg[1] or "luci/digitalwrt_dns_api.lua"
local config_path = "/etc/digitalwrt-dns/engine.conf"
local backup_path = "/root/digitalwrt-dns-cutover/engine-pre-ui-save.conf"
local temp_path = "/etc/digitalwrt-dns/.engine.ABC123"
local files = { [config_path] = "upstream 1.1.1.1:53\n" }
local response, commands = {}, {}
local allowed, candidate, fail_check, fail_health, fail_lock = true, "upstream 8.8.8.8:53\n", false, false, false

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
    if not files[from] then return nil end
    files[to], files[from] = files[from], nil
    return true
end
os.remove = function(path) files[path] = nil; return true end
os.execute = function(command)
    commands[#commands + 1] = command
    if fail_lock and command:find("config-save.lock", 1, true) and command:find("mkdir", 1, true) then return 1 end
    if fail_check and command:find("--check-config", 1, true) then return 1 end
    if fail_health and command:find(" status ", 1, true) then return 1 end
    return 0
end
package.preload["luci.http"] = function()
    return {
        getenv = function() return "POST" end,
        formvalue = function(name) return name == "config" and candidate or "token" end,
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
        if value.error then return '{"error":"' .. value.error .. '","detail":"' .. value.detail .. '"}' end
        return "{}"
    end }
end
package.preload["luci.dispatcher"] = function()
    return { test_post_security = function() return allowed end }
end

assert(loadfile(source))()
local controller = assert(package.loaded["luci.controller.digitalwrt_dns_api"])

allowed = false
controller.read("config-save")
assert(response.code == nil and files[config_path] == "upstream 1.1.1.1:53\n")

allowed, response = true, {}
controller.read("config-save")
assert(response.code == 200 and files[config_path] == candidate)
assert(files[backup_path] == "upstream 1.1.1.1:53\n")
assert(commands[#commands]:find("rmdir", 1, true))

response, fail_lock = {}, true
controller.read("config-save")
assert(response.code == 409 and response.body:find("save_in_progress", 1, true))
assert(files[config_path] == candidate)
fail_lock = false

response, fail_check, candidate = {}, true, "upstream invalid\n"
controller.read("config-save")
assert(response.code == 422 and files[config_path] == "upstream 8.8.8.8:53\n")
assert(response.body:find("invalid upstream address", 1, true))

response, fail_check, fail_health, candidate = {}, false, true, "upstream 9.9.9.9:53\n"
controller.read("config-save")
assert(response.code == 503 and files[config_path] == "upstream 8.8.8.8:53\n")
assert(response.body:find("restart_failed_rolled_back", 1, true))
assert(commands[#commands]:find("rmdir", 1, true))
print("luci-config-save: CSRF, concurrent save, validation and restart rollback passed")
