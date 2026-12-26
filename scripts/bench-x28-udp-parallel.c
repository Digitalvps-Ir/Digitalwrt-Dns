/* Concurrent local DNS latency probe. Sidecars only; never change port 53. */
#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

enum { CLIENTS = 4, WARMUP = 100, SAMPLES = 1000, PORT = 15353 };
static pthread_barrier_t gate;
static double latency[CLIENTS * SAMPLES];
static int failures[CLIENTS];

static double elapsed_us(struct timespec start, struct timespec end)
{
    return (end.tv_sec - start.tv_sec) * 1000000.0 +
           (end.tv_nsec - start.tv_nsec) / 1000.0;
}

static int compare_doubles(const void *left, const void *right)
{
    double a = *(const double *)left, b = *(const double *)right;
    return (a > b) - (a < b);
}

static void *run_client(void *arg)
{
    int client = *(int *)arg;
    const unsigned char question[] = {
        5, 's', 'm', 'o', 'k', 'e', 7, 'i', 'n', 'v', 'a', 'l', 'i', 'd', 0,
        0, 1, 0, 1
    };
    unsigned char packet[12 + sizeof(question)] = {0};
    unsigned char reply[512];
    struct sockaddr_in server = {.sin_family = AF_INET, .sin_port = htons(PORT)};
    struct timeval timeout = {.tv_sec = 2};
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0 || inet_pton(AF_INET, "127.0.0.1", &server.sin_addr) != 1 ||
        connect(fd, (struct sockaddr *)&server, sizeof(server)) < 0 ||
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) < 0) {
        failures[client]++;
    }
    packet[2] = 1;
    packet[5] = 1;
    memcpy(packet + 12, question, sizeof(question));
    pthread_barrier_wait(&gate);
    if (failures[client]) {
        if (fd >= 0) close(fd);
        return NULL;
    }
    for (int i = 0; i < WARMUP + SAMPLES; i++) {
        uint16_t id = (uint16_t)(client * (WARMUP + SAMPLES) + i + 1);
        struct timespec start, end;
        packet[0] = (unsigned char)(id >> 8);
        packet[1] = (unsigned char)id;
        clock_gettime(CLOCK_MONOTONIC, &start);
        if (send(fd, packet, sizeof(packet), 0) != (ssize_t)sizeof(packet)) {
            failures[client]++;
            continue;
        }
        ssize_t size = recv(fd, reply, sizeof(reply), 0);
        clock_gettime(CLOCK_MONOTONIC, &end);
        if (size < 16 || reply[0] != packet[0] || reply[1] != packet[1] ||
            (reply[3] & 15) != 0 || (reply[6] == 0 && reply[7] == 0)) {
            failures[client]++;
            continue;
        }
        int found = 0;
        const unsigned char expected[] = {192, 0, 2, 1};
        for (ssize_t n = 12; n <= size - (ssize_t)sizeof(expected); n++) {
            if (memcmp(reply + n, expected, sizeof(expected)) == 0) {
                found = 1;
                break;
            }
        }
        if (!found) {
            failures[client]++;
            continue;
        }
        if (i >= WARMUP) latency[client * SAMPLES + i - WARMUP] = elapsed_us(start, end);
    }
    close(fd);
    return NULL;
}

int main(void)
{
    pthread_t threads[CLIENTS];
    int ids[CLIENTS];
    struct timespec start, end;
    if (pthread_barrier_init(&gate, NULL, CLIENTS + 1) != 0) return 1;
    for (int i = 0; i < CLIENTS; i++) {
        ids[i] = i;
        if (pthread_create(&threads[i], NULL, run_client, &ids[i]) != 0) return 1;
    }
    pthread_barrier_wait(&gate);
    clock_gettime(CLOCK_MONOTONIC, &start);
    for (int i = 0; i < CLIENTS; i++) pthread_join(threads[i], NULL);
    clock_gettime(CLOCK_MONOTONIC, &end);
    pthread_barrier_destroy(&gate);
    int failed = 0;
    for (int i = 0; i < CLIENTS; i++) failed += failures[i];
    if (failed) {
        fprintf(stderr, "DNS failures=%d\n", failed);
        return 1;
    }
    qsort(latency, CLIENTS * SAMPLES, sizeof(double), compare_doubles);
    double seconds = elapsed_us(start, end) / 1000000.0;
    printf("clients=%d samples=%d errors=0 median_us=%.1f p95_us=%.1f total_qps=%.0f\n",
           CLIENTS, CLIENTS * SAMPLES, (latency[1999] + latency[2000]) / 2,
           latency[3799], (CLIENTS * (WARMUP + SAMPLES)) / seconds);
    return 0;
}
