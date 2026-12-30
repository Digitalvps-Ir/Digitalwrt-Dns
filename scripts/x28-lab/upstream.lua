local n=require 'nixio'
local s=assert(n.socket('inet','dgram'))
assert(s:bind('127.0.0.1',tonumber(arg[1])))
local endpoint=tonumber(arg[2])
local char=string.char
local answer=char(192,12,0,1,0,1,0,0,3,132,0,4,198,51,100,endpoint)
while true do
    local q, address, port=s:recvfrom(4096)
    if type(q)=='string' and #q>=17 then
        local ending=q:find(char(0),13,true)
        if ending and ending+4<=#q then
            local count=q:byte(ending+2)==1 and 1 or 0
            local head=q:sub(1,2)..char(129,128,0,1,0,count,0,0,0,0)
            s:sendto(head..q:sub(13,ending+4)..(count==1 and answer or ''), address, port)
        end
    end
end
