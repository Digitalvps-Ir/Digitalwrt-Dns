/* Local-only DNS latency probe for the X28 sidecar comparison. */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

enum { WARMUP = 100, SAMPLES = 1000, PORT = 15353 };

static int compare_doubles(const void *left, const void *right)
{
    double a = *(const double *)left;
    double b = *(const double *)right;
    return (a > b) - (a < b);
}

static double elapsed_us(const struct timespec *start, const struct timespec *end)
{
    return (end->tv_sec - start->tv_sec) * 1000000.0 +
           (end->tv_nsec - start->tv_nsec) / 1000.0;
}

static int expected_answer(const unsigned char *reply, ssize_t size)
{
    static const unsigned char expected[] = {192, 0, 2, 1};
    if (size < 16 || (reply[3] & 15) != 0 || (reply[6] == 0 && reply[7] == 0))
        return 0;
    for (ssize_t i = 12; i <= size - (ssize_t)sizeof(expected); i++) {
        if (memcmp(reply + i, expected, sizeof(expected)) == 0)
            return 1;
    }
    return 0;
}

int main(void)
{
    static const unsigned char question[] = {
        5, 's', 'm', 'o', 'k', 'e', 7, 'i', 'n', 'v', 'a', 'l', 'i', 'd', 0,
        0, 1, 0, 1
    };
    unsigned char packet[12 + sizeof(question)] = {0};
    unsigned char reply[512];
    double samples[SAMPLES];
    struct sockaddr_in server = {.sin_family = AF_INET, .sin_port = htons(PORT)};
    struct timeval timeout = {.tv_sec = 2};
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0 || inet_pton(AF_INET, "127.0.0.1", &server.sin_addr) != 1 ||
        connect(fd, (struct sockaddr *)&server, sizeof(server)) < 0 ||
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) < 0) {
        perror("socket setup");
        return 1;
    }
    packet[2] = 1; /* recursion desired */
    packet[5] = 1; /* one question */
    memcpy(packet + 12, question, sizeof(question));

    for (int i = 0; i < WARMUP + SAMPLES; i++) {
        uint16_t id = (uint16_t)(i + 1);
        struct timespec start, end;
        packet[0] = (unsigned char)(id >> 8);
        packet[1] = (unsigned char)id;
        if (clock_gettime(CLOCK_MONOTONIC, &start) != 0 ||
            send(fd, packet, sizeof(packet), 0) != (ssize_t)sizeof(packet)) {
            perror("send");
            return 1;
        }
        ssize_t size = recv(fd, reply, sizeof(reply), 0);
        if (clock_gettime(CLOCK_MONOTONIC, &end) != 0 ||
            !expected_answer(reply, size) || reply[0] != packet[0] || reply[1] != packet[1]) {
            fprintf(stderr, "DNS reply missing or invalid at query %d: %s\n", i, strerror(errno));
            return 1;
        }
        if (i >= WARMUP)
            samples[i - WARMUP] = elapsed_us(&start, &end);
    }
    close(fd);
    qsort(samples, SAMPLES, sizeof(samples[0]), compare_doubles);
    printf("samples=%d median_us=%.1f p95_us=%.1f min_us=%.1f max_us=%.1f\n",
           SAMPLES, (samples[499] + samples[500]) / 2,
           samples[949], samples[0], samples[SAMPLES - 1]);
    return 0;
}
