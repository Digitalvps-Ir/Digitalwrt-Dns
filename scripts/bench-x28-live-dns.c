/* Sidecar versus installed resolver on the same X28; no port 53 changes. */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static int compare(const void *left, const void *right)
{
    double a = *(const double *)left, b = *(const double *)right;
    return (a > b) - (a < b);
}

static double elapsed_us(struct timespec start, struct timespec end)
{
    return (end.tv_sec - start.tv_sec) * 1000000.0 +
           (end.tv_nsec - start.tv_nsec) / 1000.0;
}

static size_t make_query(unsigned char *packet, uint16_t id, int miss, int sequence)
{
    memset(packet, 0, 64);
    packet[0] = (unsigned char)(id >> 8);
    packet[1] = (unsigned char)id;
    packet[2] = 1;
    packet[5] = 1;
    size_t at = 12;
    if (miss) {
        char label[16];
        snprintf(label, sizeof(label), "q%06u", (unsigned)sequence % 1000000U);
        packet[at++] = 7;
        memcpy(packet + at, label, 7);
        at += 7;
    }
    packet[at++] = 7;
    memcpy(packet + at, "example", 7);
    at += 7;
    packet[at++] = 3;
    memcpy(packet + at, "com", 3);
    at += 3;
    packet[at++] = 0;
    packet[at++] = 0;
    packet[at++] = 1;
    packet[at++] = 0;
    packet[at++] = 1;
    return at;
}

int main(int argc, char **argv)
{
    if (argc != 4) {
        fprintf(stderr, "usage: bench-x28-live-dns PORT warm|miss SAMPLES\n");
        return 2;
    }
    int port = atoi(argv[1]);
    int miss = strcmp(argv[2], "miss") == 0;
    int samples = atoi(argv[3]);
    if (port < 1 || port > 65535 ||
        (strcmp(argv[2], "warm") != 0 && !miss) || samples < 20 || samples > 2000)
        return 2;
    double *latency = calloc((size_t)samples, sizeof(*latency));
    if (!latency) return 1;
    struct sockaddr_in server = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port)};
    struct timeval timeout = {.tv_sec = 8};
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0 || inet_pton(AF_INET, "127.0.0.1", &server.sin_addr) != 1 ||
        connect(fd, (struct sockaddr *)&server, sizeof(server)) < 0 ||
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) < 0) return 1;
    struct timespec seed;
    clock_gettime(CLOCK_REALTIME, &seed);
    int start_sequence = (int)(seed.tv_nsec % 800000);
    int warmup = miss ? 0 : 20;
    int errors = 0;
    for (int i = 0; i < warmup + samples; i++) {
        unsigned char packet[64], reply[4096];
        uint16_t id = (uint16_t)(i + 1);
        size_t length = make_query(packet, id, miss, start_sequence + i);
        struct timespec start, end;
        clock_gettime(CLOCK_MONOTONIC, &start);
        if (send(fd, packet, length, 0) != (ssize_t)length) return 1;
        ssize_t size = recv(fd, reply, sizeof(reply), 0);
        clock_gettime(CLOCK_MONOTONIC, &end);
        if (size < 12 || reply[0] != packet[0] || reply[1] != packet[1] ||
            (reply[3] & 15) == 2) {
            errors++;
            continue;
        }
        if (i >= warmup) latency[i - warmup] = elapsed_us(start, end);
    }
    close(fd);
    if (errors) {
        fprintf(stderr, "DNS errors=%d\n", errors);
        free(latency);
        return 1;
    }
    qsort(latency, (size_t)samples, sizeof(*latency), compare);
    printf("port=%d mode=%s samples=%d errors=0 median_us=%.1f p95_us=%.1f\n",
           port, argv[2], samples, latency[samples / 2],
           latency[(samples * 95 + 99) / 100 - 1]);
    free(latency);
    return 0;
}
