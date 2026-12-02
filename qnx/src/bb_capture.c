#include <errno.h>
#include <sched.h>
#include <stdio.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <time.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"
#include "bb_sha256.h"

static void set_realtime(int priority)
{
    struct sched_param param;
    memset(&param, 0, sizeof(param));
    param.sched_priority = priority;
    if (sched_setscheduler(0, SCHED_FIFO, &param) != 0)
        fprintf(stderr, "bb_capture: SCHED_FIFO unavailable: %s\n", strerror(errno));
}

static void build_frame_digest(uint64_t seq, uint64_t ts_ns, uint8_t out[BB_SHA256_SIZE])
{
    uint8_t bytes[48];
    unsigned i;
    for (i = 0; i < 8; ++i) {
        bytes[i] = (uint8_t)(seq >> (i * 8u));
        bytes[8 + i] = (uint8_t)(ts_ns >> (i * 8u));
    }
    bytes[16] = 0x42;
    bytes[17] = 0x42;
    bytes[18] = 0x44;
    bytes[19] = 0x31;
    for (i = 20; i < sizeof(bytes); ++i)
        bytes[i] = (uint8_t)(seq * 33u + i * 7u);
    bb_sha256(bytes, sizeof(bytes), out);
}

int main(void)
{
    int coid = -1;
    uint64_t seq = 0;
    struct timespec next;
    const long period_ns = 33333333L;
    int consecutive_failures = 0;

    set_realtime(30);
    clock_gettime(CLOCK_MONOTONIC, &next);
    fprintf(stderr, "bb_capture: frame source online at priority 30\n");

    for (;;) {
        bb_frame_msg msg;
        uint64_t now;
        uint32_t latency_us;

        next.tv_nsec += period_ns;
        while (next.tv_nsec >= 1000000000L) {
            next.tv_nsec -= 1000000000L;
            next.tv_sec++;
        }
        while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL) == EINTR)
            ;
        now = (uint64_t)next.tv_sec * 1000000000ull + (uint64_t)next.tv_nsec;

        if (coid < 0) {
            coid = name_open(BB_RECORDER_NAME, 0);
            if (coid < 0) {
                if (++consecutive_failures % 30 == 1)
                    fprintf(stderr, "bb_capture: waiting for recorder\n");
                continue;
            }
            consecutive_failures = 0;
        }

        memset(&msg, 0, sizeof(msg));
        msg.type = BB_MSG_FRAME;
        msg.seq = ++seq;
        msg.ts_ns = now;
        msg.size_bytes = 188u;
        build_frame_digest(msg.seq, msg.ts_ns, msg.digest);
        {
            uint64_t wall_now = bb_now_ns();
            latency_us = (uint32_t)((wall_now > now) ? (wall_now - now) / 1000u : 0u);
        }
        msg.latency_us = latency_us;

        if (MsgSend(coid, &msg, sizeof(msg), NULL, 0) != 0) {
            fprintf(stderr, "bb_capture: recorder send failed, reconnecting\n");
            name_close(coid);
            coid = -1;
            consecutive_failures++;
        }
    }
    return 0;
}
