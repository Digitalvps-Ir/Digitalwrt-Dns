/* Paced and verified UDP workload against a local, isolated benchmark port. */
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

static int cmp(const void *a, const void *b)
{
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

static double us(struct timespec a, struct timespec b)
{
    return (b.tv_sec - a.tv_sec) * 1000000.0 + (b.tv_nsec - a.tv_nsec) / 1000.0;
}

static int reply_ok(const unsigned char *p, ssize_t n, const unsigned char *q, size_t size)
{
    if (n < (ssize_t)(size + 16) || p[0] != q[0] || p[1] != q[1] ||
        (p[2] & 0x82) != 0x80 || (p[3] & 15) || p[6] || p[7] != 1 ||
        memcmp(p + 12, q + 12, size - 12))
        return 0;
    size_t at = size;
    while (at < (size_t)n && p[at] && p[at] < 64) at += (size_t)p[at] + 1;
    if (at >= (size_t)n) return 0;
    if (p[at] == 0) at++;
    else if (p[at] >= 192) at += 2;
    else return 0;
    static const unsigned char expected[] = {198, 51, 100, 41};
    return at + 14 <= (size_t)n && !p[at] && p[at+1] == 1 &&
        !p[at+2] && p[at+3] == 1 && !p[at+8] && p[at+9] == 4 &&
        !memcmp(p + at + 10, expected, sizeof(expected));
}

static size_t pack(unsigned char *q, unsigned id, unsigned key)
{
    q[0] = (unsigned char)(id >> 8);
    q[1] = (unsigned char)id;
    q[2] = 1;
    q[5] = 1;
    q[12] = 8;
    snprintf((char *)q + 13, 9, "q%07u", key);
    const unsigned char tail[] = {7,'f','i','x','t','u','r','e',4,'t','e','s','t',0,0,1,0,1};
    memcpy(q + 21, tail, sizeof(tail));
    return 21 + sizeof(tail);
}

int main(int argc, char **argv)
{
    if (argc != 4 || (strcmp(argv[1], "warm") && strcmp(argv[1], "cold"))) return 2;
    int count = atoi(argv[2]), rate = atoi(argv[3]);
    if (count < 100 || count > 30000 || rate < 10 || rate > 250) return 2;
    int warm = !strcmp(argv[1], "warm");
    const struct sockaddr_in dst = {.sin_family = AF_INET, .sin_port = htons(55360),
                                    .sin_addr.s_addr = htonl(0x7f000001)};
    const struct timeval timeout = {.tv_usec = 200000};
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0 || connect(fd, (const struct sockaddr *)&dst, sizeof(dst)) < 0 ||
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) < 0) return 1;
    double *samples = calloc((size_t)count, sizeof(*samples));
    if (!samples) return 1;
    int errors = 0, ok = 0;
    struct timespec deadline;
    clock_gettime(CLOCK_MONOTONIC, &deadline);
    for (int i = warm ? -48 : 0; i < count; i++) {
        do {
            deadline.tv_nsec += 1000000000 / rate;
            if (deadline.tv_nsec >= 1000000000) { deadline.tv_sec++; deadline.tv_nsec -= 1000000000; }
        } while (0);
        int wait;
        do wait = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &deadline, NULL); while (wait == EINTR);
        if (wait) return 1;
        unsigned char q[64] = {0}, p[2048];
        size_t size = pack(q, (unsigned)(i+49), warm ? (unsigned)(i+48) % 16 : (unsigned)i);
        struct timespec sent, done;
        clock_gettime(CLOCK_MONOTONIC, &sent);
        if (send(fd, q, size, 0) != (ssize_t)size) return 1;
        ssize_t n = recv(fd, p, sizeof(p), 0);
        clock_gettime(CLOCK_MONOTONIC, &done);
        if (!reply_ok(p, n, q, size)) { if (++errors > 20) break; continue; }
        if (i >= 0) samples[ok++] = us(sent, done);
    }
    close(fd);
    qsort(samples, (size_t)ok, sizeof(*samples), cmp);
    printf("%s requested=%d rate=%d ok=%d errors=%d p50_us=%.1f p95_us=%.1f p99_us=%.1f\n",
           argv[1], count, rate, ok, errors,
           ok ? samples[(ok*50+99)/100-1] : 0, ok ? samples[(ok*95+99)/100-1] : 0,
           ok ? samples[(ok*99+99)/100-1] : 0);
    free(samples);
    return errors || ok != count;
}
