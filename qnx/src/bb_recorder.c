#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"

#define BB_DATA_ROOT "/data/blackbox"
#define BB_EVENTS_ROOT BB_DATA_ROOT "/events"

static uint64_t written_ids[BB_MAX_EVENTS];
static uint64_t attested_ids[BB_MAX_EVENTS];

static void set_realtime(int priority)
{
    struct sched_param param;
    memset(&param, 0, sizeof(param));
    param.sched_priority = priority;
    if (sched_setscheduler(0, SCHED_FIFO, &param) != 0)
        fprintf(stderr, "bb_recorder: SCHED_FIFO unavailable: %s\n", strerror(errno));
}

static void fill_status(bb_status_reply *reply)
{
    int index = bb_stat_active_event();
    memset(reply, 0, sizeof(*reply));
    reply->type = BB_MSG_STATUS;
    reply->event_index = (uint32_t)index;
    reply->frames_ingested = bb_stat_frames_ingested();
    reply->frames_dropped = bb_stat_frames_dropped();
    reply->events_sealed = bb_stat_events_sealed();
    reply->last_seq = bb_stat_last_seq();
    reply->last_ts_ns = bb_stat_last_ts_ns();
    reply->ring_count = bb_stat_ring_count();
    reply->last_latency_us = bb_stat_last_latency_us();
    reply->max_latency_us = bb_stat_max_latency_us();
    reply->active_event = index;
    bb_copy_chain(reply->chain);

    if (index < 0) {
        int i;
        for (i = (int)BB_MAX_EVENTS - 1; i >= 0; --i) {
            if (bb_event_used(i)) {
                index = i;
                break;
            }
        }
    }
    if (index >= 0 && bb_event_used(index)) {
        reply->event_index = (uint32_t)index;
        reply->event_id = bb_event_id(index);
        reply->trigger_ts_ns = bb_event_trigger_ts(index);
        reply->sealed_ts_ns = bb_event_sealed_ts(index);
        reply->event_first_seq = bb_event_first_seq(index);
        reply->event_last_seq = bb_event_last_seq(index);
        reply->bytes = bb_event_bytes(index);
        reply->state = (uint32_t)bb_event_state_value(index);
        reply->trigger_type = (uint32_t)bb_event_type_value(index);
        reply->frame_count = bb_event_frame_count(index);
        reply->dropped_frames = bb_event_dropped_frames(index);
        bb_event_root(index, reply->root);
        bb_event_manifest_mac(index, reply->manifest_mac);
        bb_event_label(index, reply->label, (int)sizeof(reply->label));
    }
}

/* seq -> media file name map (ring is 3000; 4096 covers it with headroom). */
#define BB_MEDIA_MAP_SIZE 4096u
static char g_media_map[BB_MEDIA_MAP_SIZE][40];

static void media_map_set(uint64_t seq, const char *name)
{
    size_t len;
    if (!name || !name[0])
        return;
    len = strlen(name);
    if (len >= 40)
        len = 39;
    memcpy(g_media_map[seq % BB_MEDIA_MAP_SIZE], name, len);
    g_media_map[seq % BB_MEDIA_MAP_SIZE][len] = '\0';
}

static const char *media_map_get(uint64_t seq)
{
    return g_media_map[seq % BB_MEDIA_MAP_SIZE];
}

static int write_event_bundle(int index)
{
    char dir[256];
    char tmpdir[256];
    char path[320];
    char manifest[1600];
    char label[BB_LABEL_MAX];
    char root_hex[65];
    char mac_hex[65];
    char chain_hex[65];
    uint8_t *frames = NULL;
    int frame_count;
    int fd;
    uint64_t id;

    if (!bb_event_used(index) || bb_event_state_value(index) != BB_EVENT_SEALED)
        return -1;
    id = bb_event_id(index);
    if (written_ids[index] == id)
        return 0;

    snprintf(tmpdir, sizeof(tmpdir), BB_EVENTS_ROOT "/.partial-%llu", (unsigned long long)id);
    snprintf(dir, sizeof(dir), BB_EVENTS_ROOT "/%llu", (unsigned long long)id);
    bb_mkdir_p(BB_EVENTS_ROOT, 0750);
    bb_mkdir_p(tmpdir, 0750);

    frame_count = (int)bb_event_frame_count(index);
    frames = (uint8_t *)malloc((size_t)frame_count * BB_FRAME_RECORD_SIZE);
    if (!frames)
        return -1;
    frame_count = bb_copy_event_frames(index, frames, frame_count);

    snprintf(path, sizeof(path), "%s/frames.bin", tmpdir);
    fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0640);
    if (fd < 0) {
        free(frames);
        return -1;
    }
    if (bb_write_all(fd, frames, (size_t)frame_count * BB_FRAME_RECORD_SIZE) != 0 ||
        fsync(fd) != 0) {
        close(fd);
        free(frames);
        return -1;
    }
    close(fd);

    bb_event_label(index, label, (int)sizeof(label));
    {
        uint8_t root[BB_SHA256_SIZE];
        uint8_t mac[BB_SHA256_SIZE];
        uint8_t chain[BB_SHA256_SIZE];
        bb_event_root(index, root);
        bb_event_manifest_mac(index, mac);
        bb_event_initial_chain(index, chain);
        bb_hex(root, sizeof(root), root_hex);
        bb_hex(mac, sizeof(mac), mac_hex);
        bb_hex(chain, sizeof(chain), chain_hex);
    }

    snprintf(manifest, sizeof(manifest),
             "format=blackbox-dash-qnx/v2\n"
             "event_id=%llu\n"
             "trigger_type=%d\n"
             "trigger_ts_ns=%llu\n"
             "sealed_ts_ns=%llu\n"
             "label=%s\n"
             "first_seq=%llu\n"
             "last_seq=%llu\n"
             "frame_count=%u\n"
             "dropped_frames=%u\n"
             "post_target=%u\n"
             "bytes=%llu\n"
             "initial_chain=%s\n"
             "chain_root=%s\n"
             "manifest_mac=%s\n",
             (unsigned long long)id,
             bb_event_type_value(index),
             (unsigned long long)bb_event_trigger_ts(index),
             (unsigned long long)bb_event_sealed_ts(index),
             label,
             (unsigned long long)bb_event_first_seq(index),
             (unsigned long long)bb_event_last_seq(index),
             bb_event_frame_count(index),
             bb_event_dropped_frames(index),
             bb_event_post_target(index),
             (unsigned long long)bb_event_bytes(index),
             chain_hex,
             root_hex, mac_hex);
    snprintf(path, sizeof(path), "%s/manifest.txt", tmpdir);
    fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0640);
    if (fd < 0)
        return -1;
    if (bb_write_all(fd, manifest, strlen(manifest)) != 0 || fsync(fd) != 0) {
        close(fd);
        return -1;
    }
    close(fd);

    /* Bind real media: copy each referenced file into media/ and append
     * media_<seq>=<name>:<sha256> lines to the manifest. */
    {
        char copied_names[64][40];
        uint8_t copied_hashes[64][BB_SHA256_SIZE];
        int copied_count = 0;
        int media_fd;
        char media_dir[512];
        uint8_t *fp = frames;
        int i;
        snprintf(media_dir, sizeof(media_dir), "%s/media", tmpdir);
        bb_mkdir_p(media_dir, 0750);
        media_fd = open(path, O_WRONLY | O_APPEND);
        for (i = 0; i < frame_count; ++i, fp += BB_FRAME_RECORD_SIZE) {
            uint64_t fseq;
            const char *mname;
            uint8_t mhash[BB_SHA256_SIZE];
            char mhash_hex[65];
            char src[192], dst[640], mline[192];
            long mlen;
            int cached = -1;
            int mfd;
            int j;
            memcpy(&fseq, fp, sizeof(fseq));
            mname = media_map_get(fseq);
            if (!mname || !mname[0])
                continue;
            for (j = 0; j < copied_count; ++j) {
                if (strcmp(copied_names[j], mname) == 0) {
                    cached = j;
                    break;
                }
            }
            if (cached >= 0) {
                bb_hex(copied_hashes[cached], sizeof(copied_hashes[cached]), mhash_hex);
                snprintf(mline, sizeof(mline), "media_%llu=%s:%s\n",
                         (unsigned long long)fseq, mname, mhash_hex);
                if (media_fd >= 0)
                    bb_write_all(media_fd, mline, strlen(mline));
                continue;
            }
            snprintf(src, sizeof(src), BB_MEDIA_ROOT "/%s", mname);
            mlen = bb_hash_file(src, mhash);
            if (mlen < 0)
                continue;
            bb_hex(mhash, sizeof(mhash), mhash_hex);
            snprintf(dst, sizeof(dst), "%s/%s", media_dir, mname);
            mfd = open(src, O_RDONLY);
            if (mfd >= 0) {
                int ofd = open(dst, O_WRONLY | O_CREAT | O_TRUNC, 0640);
                if (ofd >= 0) {
                    uint8_t mbuf[4096];
                    ssize_t mn;
                    int ok = 1;
                    while ((mn = read(mfd, mbuf, sizeof(mbuf))) > 0) {
                        if (bb_write_all(ofd, mbuf, (size_t)mn) != 0) {
                            ok = 0;
                            break;
                        }
                    }
                    if (mn < 0)
                        ok = 0;
                    if (ok)
                        fsync(ofd);
                    close(ofd);
                }
                close(mfd);
            }
            if (copied_count < (int)(sizeof(copied_names) / sizeof(copied_names[0]))) {
                strncpy(copied_names[copied_count], mname,
                        sizeof(copied_names[copied_count]) - 1u);
                copied_names[copied_count][sizeof(copied_names[copied_count]) - 1u] = '\0';
                memcpy(copied_hashes[copied_count], mhash, BB_SHA256_SIZE);
                copied_count++;
            }
            snprintf(mline, sizeof(mline), "media_%llu=%s:%s\n",
                     (unsigned long long)fseq, mname, mhash_hex);
            if (media_fd >= 0)
                bb_write_all(media_fd, mline, strlen(mline));
        }
        if (media_fd >= 0) {
            fsync(media_fd);
            close(media_fd);
        }
        bb_sync_path(media_dir);
    }
    free(frames);
    bb_sync_path(tmpdir);
    if (rename(tmpdir, dir) != 0) {
        fprintf(stderr, "bb_recorder: publish failed: %s\n", strerror(errno));
        return -1;
    }
    bb_sync_path(BB_EVENTS_ROOT);
    written_ids[index] = id;
    printf("bb_recorder: sealed event %llu at %s\n", (unsigned long long)id, dir);
    fflush(stdout);
    return 0;
}

static int notify_sealer(int index)
{
    bb_seal_msg msg;
    bb_seal_reply reply;
    int coid;
    int result = -1;
    if (!bb_event_used(index) || bb_event_state_value(index) != BB_EVENT_SEALED)
        return -1;
    coid = name_open(BB_SEALER_NAME, 0);
    if (coid < 0) {
        fprintf(stderr, "bb_recorder: sealer unavailable\n");
        return -1;
    }
    memset(&msg, 0, sizeof(msg));
    msg.type = BB_MSG_SEAL;
    msg.event_id = bb_event_id(index);
    msg.first_seq = bb_event_first_seq(index);
    msg.last_seq = bb_event_last_seq(index);
    msg.sealed_ts_ns = bb_event_sealed_ts(index);
    msg.frame_count = bb_event_frame_count(index);
    msg.dropped_frames = bb_event_dropped_frames(index);
    bb_event_root(index, msg.root);
    bb_event_manifest_mac(index, msg.manifest_mac);
    if (MsgSend(coid, &msg, sizeof(msg), &reply, sizeof(reply)) == 0) {
        result = reply.result;
        printf("bb_recorder: sealer accepted event %llu (result=%d)\n",
               (unsigned long long)msg.event_id, reply.result);
    } else {
        fprintf(stderr, "bb_recorder: sealer send failed: %s\n", strerror(errno));
    }
    name_close(coid);
    return result;
}

int main(void)
{
    name_attach_t *attach;
    union {
        uint16_t type;
        bb_frame_msg frame;
        bb_trigger_msg trigger;
        bb_command_msg command;
        bb_status_reply status;
        struct _pulse pulse;
    } msg;
    uint8_t key[BB_SHA256_SIZE];

    set_realtime(45);
    if (bb_mkdir_p(BB_DATA_ROOT, 0750) != 0)
        fprintf(stderr, "bb_recorder: cannot create data root\n");
    if (bb_load_or_create_key(BB_DATA_ROOT "/device.key", key) != 0) {
        fprintf(stderr, "bb_recorder: cannot load device key\n");
        return 1;
    }
    if (bb_init(key) != 0)
        return 1;
    bb_set_event_id_base((uint64_t)time(NULL) * 1000000ull + (uint64_t)getpid());

    attach = name_attach(NULL, BB_RECORDER_NAME, NAME_FLAG_ATTACH_GLOBAL);
    if (!attach) {
        fprintf(stderr, "bb_recorder: name_attach failed: %s\n", strerror(errno));
        return 1;
    }
    bb_write_pid_file(BB_DATA_ROOT "/recorder.pid", getpid());
    printf("bb_recorder: online; channel=%d pid=%d\n", attach->chid, getpid());
    fflush(stdout);

    for (;;) {
        int rcvid = MsgReceive(attach->chid, &msg, sizeof(msg), NULL);
        int index;
        if (rcvid < 0) {
            if (errno == EINTR)
                continue;
            fprintf(stderr, "bb_recorder: MsgReceive failed: %s\n", strerror(errno));
            break;
        }
        if (rcvid == 0) {
            if (msg.pulse.code == _PULSE_CODE_DISCONNECT)
                ConnectDetach(msg.pulse.scoid);
            continue;
        }

        switch (msg.type) {
        case BB_MSG_FRAME:
            if (bb_ingest_frame(msg.frame.seq, msg.frame.ts_ns, msg.frame.digest,
                                msg.frame.size_bytes, msg.frame.latency_us) != 0)
                MsgError(rcvid, EINVAL);
            else {
                media_map_set(msg.frame.seq, msg.frame.media_name);
                MsgReply(rcvid, EOK, NULL, 0);
            }
            for (index = 0; index < (int)BB_MAX_EVENTS; ++index) {
                if (bb_event_used(index) &&
                    bb_event_state_value(index) == BB_EVENT_SEALED &&
                    written_ids[index] != bb_event_id(index)) {
                    write_event_bundle(index);
                }
                if (bb_event_used(index) &&
                    bb_event_state_value(index) == BB_EVENT_SEALED &&
                    written_ids[index] == bb_event_id(index) &&
                    attested_ids[index] != bb_event_id(index)) {
                    if (notify_sealer(index) == 0)
                        attested_ids[index] = bb_event_id(index);
                }
            }
            break;
        case BB_MSG_TRIGGER:
            index = bb_trigger(msg.trigger.trigger_type, msg.trigger.ts_ns,
                               msg.trigger.pre_frames, msg.trigger.post_frames,
                               msg.trigger.label);
            if (index >= 0) {
                bb_status_reply reply;
                fill_status(&reply);
                reply.result = 0;
                reply.event_index = (uint32_t)index;
                MsgReply(rcvid, EOK, &reply, sizeof(reply));
            } else {
                MsgReply(rcvid, index == -2 ? EBUSY : EINVAL, NULL, 0);
            }
            break;
        case BB_MSG_STATUS: {
            bb_status_reply reply;
            fill_status(&reply);
            reply.type = BB_MSG_STATUS;
            reply.result = 0;
            MsgReply(rcvid, EOK, &reply, sizeof(reply));
            break;
        }
        case BB_MSG_COMMAND: {
            bb_status_reply reply;
            if (msg.command.command == BB_CMD_STATUS) {
                fill_status(&reply);
                reply.result = 0;
                MsgReply(rcvid, EOK, &reply, sizeof(reply));
            } else if (msg.command.command == BB_CMD_CRASH) {
                index = bb_trigger(BB_TRIGGER_IMPACT, msg.command.ts_ns, 900, 90, "4.5G crash");
                fill_status(&reply);
                reply.result = index;
                reply.event_index = index >= 0 ? (uint32_t)index : 0u;
                MsgReply(rcvid, index >= 0 ? EOK : EBUSY, &reply, sizeof(reply));
            } else if (msg.command.command == BB_CMD_TRAFFIC_STOP) {
                index = bb_trigger(BB_TRIGGER_TRAFFIC_STOP, msg.command.ts_ns, 1800, 150, "traffic stop");
                fill_status(&reply);
                reply.result = index;
                reply.event_index = index >= 0 ? (uint32_t)index : 0u;
                MsgReply(rcvid, index >= 0 ? EOK : EBUSY, &reply, sizeof(reply));
            } else if (msg.command.command == BB_CMD_PANIC) {
                index = bb_trigger(BB_TRIGGER_PANIC, msg.command.ts_ns, 1800, 90, "panic witness");
                fill_status(&reply);
                reply.result = index;
                reply.event_index = index >= 0 ? (uint32_t)index : 0u;
                MsgReply(rcvid, index >= 0 ? EOK : EBUSY, &reply, sizeof(reply));
            } else if (msg.command.command == BB_CMD_SEAL_NOW) {
                char label[BB_LABEL_MAX];
                memcpy(label, msg.command.label, sizeof(label) - 1u);
                label[sizeof(label) - 1u] = '\0';
                index = bb_trigger(BB_TRIGGER_MANUAL, msg.command.ts_ns, 1800, 0,
                                   label[0] ? label : "manual seal");
                fill_status(&reply);
                reply.result = index;
                reply.event_index = index >= 0 ? (uint32_t)index : 0u;
                MsgReply(rcvid, index >= 0 ? EOK : EBUSY, &reply, sizeof(reply));
            } else {
                MsgReply(rcvid, EINVAL, NULL, 0);
            }
            break;
        }
        default:
            MsgError(rcvid, ENOSYS);
            break;
        }
    }

    name_detach(attach, 0);
    return 0;
}
