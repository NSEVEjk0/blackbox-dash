#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <time.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"
#include "bb_sha256.h"

#define BB_MAX_MEDIA 512
#define BB_MAX_MEDIA_NAME 40

static void set_realtime(int priority)
{
    struct sched_param param;
    memset(&param, 0, sizeof(param));
    param.sched_priority = priority;
    if (sched_setscheduler(0, SCHED_FIFO, &param) != 0)
        fprintf(stderr, "bb_capture: SCHED_FIFO unavailable: %s\n", strerror(errno));
}

/* List media file names in BB_MEDIA_ROOT. Returns count (0 if none). */
static int list_media(char names[][BB_MAX_MEDIA_NAME], int max)
{
    DIR *dir;
    struct dirent *ent;
    int count = 0;
    dir = opendir(BB_MEDIA_ROOT);
    if (!dir)
        return 0;
    while ((ent = readdir(dir)) != NULL && count < max) {
        size_t len;
        if (ent->d_name[0] == '.')
            continue;
        len = strlen(ent->d_name);
        if (len == 0 || len >= BB_MAX_MEDIA_NAME)
            continue;
        strcpy(names[count], ent->d_name);
        count++;
    }
    closedir(dir);
    return count;
}

/* Hash the actual bytes of media file `name` into out[32].
 * Returns the byte length on success, -1 on failure. */
static long hash_media_file(const char *name, uint8_t out[BB_SHA256_SIZE])
{
    char path[128];
    snprintf(path, sizeof(path), "%s/%s", BB_MEDIA_ROOT, name);
    return bb_hash_file(path, out);
}

int main(void)
{
    static char media_names[BB_MAX_MEDIA][BB_MAX_MEDIA_NAME];
    int media_count;
    int media_index = 0;
    int coid = -1;
    uint64_t seq = 0;
    struct timespec next;
    const long period_ns = 33333333L;
    int consecutive_failures = 0;

    set_realtime(30);
    clock_gettime(CLOCK_MONOTONIC, &next);

    media_count = list_media(media_names, BB_MAX_MEDIA);
    if (media_count > 0) {
        fprintf(stderr, "bb_capture: frame source online at priority 30 (%d media files)\n",
                media_count);
    } else {
        fprintf(stderr, "bb_capture: frame source online at priority 30 (no media; synthetic digests)\n");
    }

    for (;;) {
        bb_frame_msg msg;
        uint64_t deadline;
        uint64_t now;
        uint32_t latency_us;

        next.tv_nsec += period_ns;
        while (next.tv_nsec >= 1000000000L) {
            next.tv_nsec -= 1000000000L;
            next.tv_sec++;
        }
        while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL) == EINTR)
            ;
        deadline = (uint64_t)next.tv_sec * 1000000000ull + (uint64_t)next.tv_nsec;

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
        now = bb_now_ns();
        if (now == 0u)
            now = deadline;
        msg.ts_ns = now;

        if (media_count > 0) {
            /* Real media: hash the actual image bytes and carry the file name. */
            long media_len = hash_media_file(media_names[media_index], msg.digest);
            if (media_len > 0) {
                msg.size_bytes = (uint32_t)media_len;
                strcpy(msg.media_name, media_names[media_index]);
                media_index = (media_index + 1) % media_count;
            } else {
                /* Fall back to a synthetic digest if the file vanished. */
                uint8_t bytes[48];
                unsigned i;
                for (i = 0; i < 8; ++i) {
                    bytes[i] = (uint8_t)(msg.seq >> (i * 8u));
                    bytes[8 + i] = (uint8_t)(msg.ts_ns >> (i * 8u));
                }
                bytes[16] = 0x42;
                bytes[17] = 0x42;
                bytes[18] = 0x44;
                bytes[19] = 0x31;
                for (i = 20; i < sizeof(bytes); ++i)
                    bytes[i] = (uint8_t)(msg.seq * 33u + i * 7u);
                bb_sha256(bytes, sizeof(bytes), msg.digest);
                msg.size_bytes = 188u;
            }
        } else {
            /* No media directory: synthetic digest (previous behavior). */
            uint8_t bytes[48];
            unsigned i;
            for (i = 0; i < 8; ++i) {
                bytes[i] = (uint8_t)(msg.seq >> (i * 8u));
                bytes[8 + i] = (uint8_t)(msg.ts_ns >> (i * 8u));
            }
            bytes[16] = 0x42;
            bytes[17] = 0x42;
            bytes[18] = 0x44;
            bytes[19] = 0x31;
            for (i = 20; i < sizeof(bytes); ++i)
                bytes[i] = (uint8_t)(msg.seq * 33u + i * 7u);
            bb_sha256(bytes, sizeof(bytes), msg.digest);
            msg.size_bytes = 188u;
        }

        {
            latency_us = (uint32_t)((now > deadline) ? (now - deadline) / 1000u : 0u);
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
