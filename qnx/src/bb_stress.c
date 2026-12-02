#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

static volatile int stop_flag;

static void *burn(void *arg)
{
    volatile unsigned long value = (unsigned long)arg;
    while (!stop_flag)
        value = value * 1664525u + 1013904223u;
    return 0;
}

int main(int argc, char **argv)
{
    int threads = argc > 1 ? atoi(argv[1]) : 8;
    int seconds = argc > 2 ? atoi(argv[2]) : 10;
    pthread_t *ids;
    int i;
    if (threads < 1)
        threads = 1;
    if (threads > 64)
        threads = 64;
    ids = calloc((size_t)threads, sizeof(*ids));
    if (!ids)
        return 1;
    printf("bb_stress: flooding %d CPUs for %d seconds\n", threads, seconds);
    for (i = 0; i < threads; ++i)
        pthread_create(&ids[i], NULL, burn, (void *)(unsigned long)(i + 1));
    sleep((unsigned)seconds);
    stop_flag = 1;
    for (i = 0; i < threads; ++i)
        pthread_join(ids[i], NULL);
    free(ids);
    printf("bb_stress: done\n");
    return 0;
}
