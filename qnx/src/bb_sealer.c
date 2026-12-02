#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"

#define BB_DATA_ROOT "/data/blackbox"

int main(void)
{
    name_attach_t *attach;
    bb_seal_msg msg;
    bb_seal_reply reply;
    uint8_t key[BB_SHA256_SIZE];
    uint8_t seal[BB_SHA256_SIZE];
    char dir[256];
    char path[320];
    char tmp_path[320];
    char seal_hex[65];
    char root_hex[65];
    char manifest_hex[65];
    char line[1024];
    int rcvid;
    int fd;

    if (bb_mkdir_p(BB_DATA_ROOT, 0750) != 0)
        return 1;
    if (bb_load_or_create_key(BB_DATA_ROOT "/device.key", key) != 0) {
        fprintf(stderr, "bb_sealer: cannot load device key\n");
        return 1;
    }
    attach = name_attach(NULL, BB_SEALER_NAME, NAME_FLAG_ATTACH_GLOBAL);
    if (!attach) {
        fprintf(stderr, "bb_sealer: name_attach failed: %s\n", strerror(errno));
        return 1;
    }
    printf("bb_sealer: isolated signer online; channel=%d pid=%d\n", attach->chid, getpid());
    fflush(stdout);

    for (;;) {
        rcvid = MsgReceive(attach->chid, &msg, sizeof(msg), NULL);
        if (rcvid < 0)
            continue;
        if (rcvid == 0) {
            struct _pulse *pulse = (struct _pulse *)&msg;
            if (pulse->code == _PULSE_CODE_DISCONNECT)
                ConnectDetach(pulse->scoid);
            continue;
        }
        if (msg.type != BB_MSG_SEAL) {
            MsgError(rcvid, ENOSYS);
            continue;
        }

        bb_attestation_mac(key, msg.event_id, msg.first_seq, msg.last_seq,
                           msg.sealed_ts_ns, msg.frame_count, msg.dropped_frames,
                           msg.root, msg.manifest_mac, seal);
        bb_hex(seal, sizeof(seal), seal_hex);
        bb_hex(msg.root, sizeof(msg.root), root_hex);
        bb_hex(msg.manifest_mac, sizeof(msg.manifest_mac), manifest_hex);
        snprintf(dir, sizeof(dir), BB_DATA_ROOT "/events/%llu", (unsigned long long)msg.event_id);
        bb_mkdir_p(dir, 0750);
        snprintf(path, sizeof(path), "%s/seal.txt", dir);
        snprintf(tmp_path, sizeof(tmp_path), "%s/seal.txt.tmp.%d", dir, (int)getpid());
        snprintf(line, sizeof(line),
                 "format=blackbox-dash-qnx-seal/v1\n"
                 "event_id=%llu\n"
                 "first_seq=%llu\n"
                 "last_seq=%llu\n"
                 "sealed_ts_ns=%llu\n"
                 "frame_count=%u\n"
                 "dropped_frames=%u\n"
                 "chain_root=%s\n"
                 "manifest_mac=%s\n"
                 "attestation_mac=%s\n",
                 (unsigned long long)msg.event_id,
                 (unsigned long long)msg.first_seq,
                 (unsigned long long)msg.last_seq,
                 (unsigned long long)msg.sealed_ts_ns,
                 msg.frame_count, msg.dropped_frames,
                 root_hex, manifest_hex, seal_hex);
        fd = open(tmp_path, O_WRONLY | O_CREAT | O_TRUNC, 0640);
        if (fd < 0) {
            MsgReply(rcvid, EIO, NULL, 0);
            continue;
        }
        if (bb_write_all(fd, line, strlen(line)) != 0 || fsync(fd) != 0) {
            close(fd);
            unlink(tmp_path);
            MsgReply(rcvid, EIO, NULL, 0);
            continue;
        }
        close(fd);
        if (rename(tmp_path, path) != 0) {
            unlink(tmp_path);
            MsgReply(rcvid, EIO, NULL, 0);
            continue;
        }
        bb_sync_path(dir);
        memset(&reply, 0, sizeof(reply));
        reply.type = BB_MSG_SEAL;
        reply.result = 0;
        memcpy(reply.seal_mac, seal, sizeof(seal));
        MsgReply(rcvid, EOK, &reply, sizeof(reply));
        printf("bb_sealer: signed event %llu\n", (unsigned long long)msg.event_id);
        fflush(stdout);
    }
    return 0;
}
