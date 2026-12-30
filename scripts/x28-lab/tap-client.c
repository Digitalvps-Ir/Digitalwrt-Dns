/* Isolated X28 TAP fixture: never opens a physical interface. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/if_tun.h>
#include <net/if.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

enum { PORT = 55355, SOURCE_PORT = 52900 };
static const unsigned char router_ip[4] = {192, 0, 2, 1};

static void put16(unsigned char *p, unsigned value)
{
    p[0] = (unsigned char)(value >> 8);
    p[1] = (unsigned char)value;
}

static unsigned get16(const unsigned char *p)
{
    return ((unsigned)p[0] << 8) | p[1];
}

static unsigned ip_checksum(const unsigned char *p)
{
    unsigned sum = 0;
    for (unsigned i = 0; i < 20; i += 2) sum += get16(p + i);
    return ~(sum + (sum >> 16)) & 65535;
}

static int receive(int fd, unsigned char *packet, unsigned type,
                   const unsigned char client_mac[6], const unsigned char client_ip[4])
{
    struct pollfd pollfd = {.fd = fd, .events = POLLIN};
    for (int i = 0; i < 25; i++) {
        if (poll(&pollfd, 1, 120) <= 0) continue;
        ssize_t size = read(fd, packet, 2048);
        if (size < 42) continue;
        if (get16(packet + 12) == 0x0806 && get16(packet + 20) == 1 &&
            !memcmp(packet + 38, client_ip, 4)) {
            unsigned char reply[42];
            memcpy(reply, packet, sizeof(reply));
            memcpy(reply, packet + 22, 6);
            memcpy(reply + 6, client_mac, 6);
            put16(reply + 20, 2);
            memcpy(reply + 32, packet + 22, 10);
            memcpy(reply + 22, client_mac, 6);
            memcpy(reply + 28, client_ip, 4);
            if (write(fd, reply, sizeof(reply)) != sizeof(reply)) return -1;
            continue;
        }
        if (get16(packet + 12) != type || memcmp(packet, client_mac, 6)) continue;
        if (type == 0x0806 && get16(packet + 20) == 2 &&
            !memcmp(packet + 28, router_ip, 4)) return (int)size;
        if (type == 0x0800 && size >= 54 && packet[14] == 0x45 &&
            packet[23] == 17 && get16(packet + 34) == PORT &&
            get16(packet + 36) == SOURCE_PORT && get16(packet + 42) == 0x7b91)
            return (int)size;
    }
    return -1;
}

static size_t make_question(unsigned char *p, const char *name)
{
    put16(p, 0x7b91);
    p[2] = 1;
    p[5] = 1;
    size_t length = 12;
    while (*name) {
        const char *dot = strchr(name, '.');
        size_t n = dot ? (size_t)(dot - name) : strlen(name);
        if (n < 1 || n > 63 || length + n >= 230) return 0;
        p[length++] = (unsigned char)n;
        memcpy(p + length, name, n);
        length += n;
        if (!dot) break;
        name = dot + 1;
    }
    p[length + 2] = 1;
    p[length + 4] = 1;
    return length + 5;
}

int main(int argc, char **argv)
{
    if (argc != 3 || (strcmp(argv[1], "2") && strcmp(argv[1], "3"))) return 2;
    unsigned char client_ip[4] = {192, 0, 2, (unsigned char)(argv[1][0] - '0')};
    unsigned char client_mac[6] = {2, 0x58, 0x28, 0, 0, client_ip[3]};
    int fd = open("/dev/net/tun", O_RDWR | O_CLOEXEC);
    if (fd < 0) { perror("open tap"); return 1; }
    struct ifreq request = {.ifr_name = "dwrt-mac-test", .ifr_flags = IFF_TAP | IFF_NO_PI};
    if (ioctl(fd, TUNSETIFF, &request) < 0) { perror("attach tap"); return 1; }

    unsigned char arp[42] = {0};
    memset(arp, 0xff, 6);
    memcpy(arp + 6, client_mac, 6);
    put16(arp + 12, 0x0806);
    put16(arp + 14, 1);
    put16(arp + 16, 0x0800);
    arp[18] = 6;
    arp[19] = 4;
    put16(arp + 20, 1);
    memcpy(arp + 22, client_mac, 6);
    memcpy(arp + 28, client_ip, 4);
    memcpy(arp + 38, router_ip, 4);
    unsigned char reply[2048];
    usleep(70000);
    int learned = -1;
    for (int attempt = 0; attempt < 2 && learned < 0; attempt++) {
        if (write(fd, arp, sizeof(arp)) != sizeof(arp)) break;
        learned = receive(fd, reply, 0x0806, client_mac, client_ip);
    }
    if (learned < 0) {
        fputs("isolated ARP failed\n", stderr);
        return 1;
    }

    unsigned char dns[300] = {0};
    size_t question = make_question(dns + 42, argv[2]);
    if (!question) return 2;
    memcpy(dns, reply + 6, 6);
    memcpy(dns + 6, client_mac, 6);
    put16(dns + 12, 0x0800);
    dns[14] = 0x45;
    put16(dns + 16, 28 + (unsigned)question);
    dns[22] = 64;
    dns[23] = 17;
    memcpy(dns + 26, client_ip, 4);
    memcpy(dns + 30, router_ip, 4);
    put16(dns + 24, ip_checksum(dns + 14));
    put16(dns + 34, SOURCE_PORT);
    put16(dns + 36, PORT);
    put16(dns + 38, 8 + (unsigned)question);
    int size;
    if (write(fd, dns, 42 + question) != (ssize_t)(42 + question) ||
        (size = receive(fd, reply, 0x0800, client_mac, client_ip)) < 0) {
        fputs("isolated DNS timed out\n", stderr);
        return 1;
    }
    unsigned answers = get16(reply + 48);
    printf("client=%u name=%s rcode=%u answers=%u", client_ip[3], argv[2], reply[45] & 15, answers);
    if (answers && size > 57)
        printf(" last4=%u.%u.%u.%u", reply[size-4], reply[size-3], reply[size-2], reply[size-1]);
    puts("");
    close(fd);
    return 0;
}
