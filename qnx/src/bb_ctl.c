#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"

static int send_status_query(int coid, bb_status_reply *reply)
{
    bb_command_msg msg;
    memset(&msg, 0, sizeof(msg));
    msg.type = BB_MSG_COMMAND;
    msg.command = BB_CMD_STATUS;
    return MsgSend(coid, &msg, sizeof(msg), reply, sizeof(*reply));
}

static int send_command(uint32_t command, const char *label)
{
    bb_command_msg msg;
    bb_status_reply reply;
    int coid = name_open(BB_RECORDER_NAME, 0);
    int rc;
    if (coid < 0) {
        fprintf(stderr, "bbctl: recorder unavailable: %s\n", strerror(errno));
        return 1;
    }
    memset(&msg, 0, sizeof(msg));
    msg.type = BB_MSG_COMMAND;
    msg.command = command;
    msg.ts_ns = bb_now_ns();
    if (label)
        strncpy(msg.label, label, sizeof(msg.label) - 1u);
    rc = MsgSend(coid, &msg, sizeof(msg), &reply, sizeof(reply));
    name_close(coid);
    if (rc != 0) {
        fprintf(stderr, "bbctl: command failed: %s\n", strerror(errno));
        return 2;
    }
    printf("event=%llu state=%u frames=%u drops=%u root=",
           (unsigned long long)reply.event_id, reply.state,
           reply.frame_count, reply.dropped_frames);
    {
        char hex[65];
        bb_hex(reply.root, sizeof(reply.root), hex);
        printf("%s\n", hex);
    }
    return 0;
}

static void print_status(void)
{
    bb_status_reply reply;
    char hex[65];
    int coid = name_open(BB_RECORDER_NAME, 0);
    if (coid < 0) {
        fprintf(stderr, "bbctl: recorder unavailable: %s\n", strerror(errno));
        return;
    }
    if (send_status_query(coid, &reply) == 0) {
        bb_hex(reply.chain, sizeof(reply.chain), hex);
        printf("frames=%llu drops=%llu ring=%u/%u last_seq=%llu latency=%uus max=%uus active=%d sealed=%llu chain=%s\n",
               (unsigned long long)reply.frames_ingested,
               (unsigned long long)reply.frames_dropped,
               reply.ring_count, BB_RING_CAPACITY,
               (unsigned long long)reply.last_seq,
               reply.last_latency_us, reply.max_latency_us,
               reply.active_event,
               (unsigned long long)reply.events_sealed, hex);
        if (reply.event_id) {
            char root[65];
            bb_hex(reply.root, sizeof(reply.root), root);
            printf("event=%llu type=%u state=%u frames=%u drops=%u root=%s\n",
                   (unsigned long long)reply.event_id, reply.trigger_type, reply.state,
                   reply.frame_count, reply.dropped_frames, root);
        }
    }
    name_close(coid);
}

int main(int argc, char **argv)
{
    const char *cmd = argc > 1 ? argv[1] : "status";
    if (strcmp(cmd, "status") == 0) {
        print_status();
        return 0;
    }
    if (strcmp(cmd, "crash") == 0)
        return send_command(BB_CMD_CRASH, "4.5G crash");
    if (strcmp(cmd, "stop") == 0)
        return send_command(BB_CMD_TRAFFIC_STOP, "traffic stop");
    if (strcmp(cmd, "panic") == 0)
        return send_command(BB_CMD_PANIC, "panic witness");
    if (strcmp(cmd, "seal") == 0)
        return send_command(BB_CMD_SEAL_NOW, "manual seal");
    if (strcmp(cmd, "killui") == 0) {
        int rc = system("slay -f bb_dashboard");
        printf("bbctl: requested HAM recovery of dashboard (rc=%d)\n", rc);
        return 0;
    }
    if (strcmp(cmd, "stress") == 0) {
        int rc = system("bb_stress 8 10 >/dev/null 2>&1 &");
        printf("bbctl: launched CPU flood (rc=%d)\n", rc);
        return 0;
    }
    fprintf(stderr, "usage: bbctl status|crash|stop|panic|seal|killui|stress\n");
    return 2;
}
