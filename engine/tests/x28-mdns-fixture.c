/* Isolated IPv4 legacy-unicast mDNS responder for the X28 smoke test. */
#include <arpa/inet.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

int main(void)
{
    static const unsigned char question[] = {
        10, 'r', 'c', '1', '8', '-', 'p', 'r', 'o', 'b', 'e',
        5, 'l', 'o', 'c', 'a', 'l', 0, 0, 1, 0, 1
    };
    static const unsigned char rr[] = {192, 12, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, 192, 0, 2, 55};
    const int fd = socket(AF_INET, SOCK_DGRAM, 0);
    const int yes = 1;
    struct sockaddr_in local = { .sin_family = AF_INET, .sin_port = htons(5353) };
    struct ip_mreq membership = {
        .imr_multiaddr.s_addr = inet_addr("224.0.0.251"),
        .imr_interface.s_addr = inet_addr("127.0.0.1")
    };
    if (fd < 0 || setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes)) < 0
        || bind(fd, (struct sockaddr *)&local, sizeof(local)) < 0
        || setsockopt(fd, IPPROTO_IP, IP_ADD_MEMBERSHIP, &membership, sizeof(membership)) < 0) {
        perror("mDNS fixture");
        return 1;
    }
    for (;;) {
        struct sockaddr_in peer;
        socklen_t address_size = sizeof(peer);
        unsigned char packet[512];
        ssize_t size = recvfrom(fd, packet, sizeof(packet), 0, (struct sockaddr *)&peer, &address_size);
        if (size != 12 + (ssize_t)sizeof(question) || peer.sin_addr.s_addr != htonl(INADDR_LOOPBACK)
            || memcmp(packet + 12, question, sizeof(question)) != 0) {
            continue;
        }
        packet[2] = 0x84;
        packet[7] = 1;
        memcpy(packet + size, rr, sizeof(rr));
        if (sendto(fd, packet, (size_t)size + sizeof(rr), 0, (struct sockaddr *)&peer, sizeof(peer)) < 0) {
            perror("mDNS fixture reply");
        }
    }
}
