-- Exercises the authenticated dispatcher action with a mocked fixed loopback socket.
local source = arg[1] or "luci/digitalwrt_dns_api.lua"
local body = '{"queries":25,"request_windows":{"sampled_seconds":2,"last_second":0,"last_minute":25,"last_hour":25,"last_day":25}}'
local function http_reply(status, length)
    return "HTTP/1.1 " .. (status or "200 OK") .. "\r\nContent-Type: application/json\r\nContent-Length: "
        .. (length or #body) .. "\r\n\r\n" .. body
end
local received, response, data = http_reply(), {}, nil
local method, good_connection = "GET", true

package.preload["luci.http"] = function()
    return {
        getenv = function() return method end,
        status = function(code) response.code = code end,
        header = function(name, value) response[name] = value end,
        prepare_content = function(value) response.content_type = value end,
        write = function(value) response.body = value end,
    }
end
package.preload["luci.util"] = function()
    return { exec = function() error("metrics must not spawn wget") end }
end
package.preload["luci.jsonc"] = function()
    return { parse = function(value)
        assert(value == body)
        return { queries = 25, request_windows = {
            sampled_seconds = 2, last_second = 0, last_minute = 25, last_hour = 25, last_day = 25
        } }
    end }
end
package.preload["nixio"] = function()
    return { socket = function(family, kind)
        assert(family == "inet" and kind == "stream")
        data = received
        return {
            setsockopt = function(_, level, option, value)
                assert(level == "socket" and (option == "rcvtimeo" or option == "sndtimeo") and value == 1)
                return true
            end,
            connect = function(_, host, port)
                assert(host == "127.0.0.1" and port == 16081)
                return good_connection
            end,
            send = function(_, value)
                assert(value == "GET /v1/metrics HTTP/1.0\r\n\r\n")
                return #value
            end,
            recv = function(_, limit)
                assert(limit == 2048)
                local chunk = data:sub(1, 13)
                data = data:sub(14)
                return chunk
            end,
            close = function() response.closed = true end,
        }
    end }
end

assert(loadfile(source))()
local api = assert(package.loaded["luci.controller.digitalwrt_dns_api"])
api.read("metrics")
assert(response.code == 200 and response.body == body and response.closed)

response = {}
api.read("metrics-export")
assert(response.code == 200 and response.content_type:match("^text/plain"))
assert(response.body:find("digitalwrt_dns_queries_total 25\n", 1, true))
assert(response.body:find("digitalwrt_dns_requests_last_second 0\n", 1, true))
assert(response.body:find("digitalwrt_dns_requests_last_day 25\n", 1, true))

for _, invalid in ipairs({ http_reply("503 Service Unavailable"), http_reply(nil, 9000), http_reply(nil, #body + 1), "" }) do
    received, response = invalid, {}
    api.read("metrics")
    assert(response.code == 503 and response.closed)
end

good_connection, response = false, {}
api.read("metrics-export")
assert(response.code == 503 and response.closed)

method, response = "POST", {}
api.read("metrics")
assert(response.code == 405 and not response.closed)
print("PASS: fixed loopback metrics transport, bounded and partial reads, failures and Prometheus export")
