#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <time.h>
#include <unistd.h>

#include "bb_common.h"
#include "bb_ipc.h"

int main(void)
{
    int failures = 0;
    unsigned long sample = 0;
    if (bb_mkdir_p("/data/blackbox", 0750) != 0)
        fprintf(stderr, "bb_dashboard: cannot create data root\n");
    else if (bb_write_pid_file("/data/blackbox/dashboard.pid", getpid()) != 0)
        fprintf(stderr, "bb_dashboard: cannot publish pid file\n");
    printf("bb_dashboard: UI process pid=%d; HAM heartbeat target\n", getpid());
    fflush(stdout);
    for (;;) {
        bb_command_msg msg;
        bb_status_reply reply;
        int coid = name_open(BB_RECORDER_NAME, 0);
        if (coid < 0) {
            if (++failures % 5 == 1)
                fprintf(stderr, "bb_dashboard: recorder unavailable\n");
            sleep(1);
            continue;
        }
        failures = 0;
        memset(&msg, 0, sizeof(msg));
        msg.type = BB_MSG_COMMAND;
        msg.command = BB_CMD_STATUS;
        if (MsgSend(coid, &msg, sizeof(msg), &reply, sizeof(reply)) == 0) {
            char root[65];
            bb_hex(reply.root, sizeof(reply.root), root);
            printf("{\"sample\":%lu,\"pid\":%d,\"frames\":%llu,\"drops\":%llu,\"ring\":%u,\"last_seq\":%llu,\"latency_us\":%u,\"max_latency_us\":%u,\"active_event\":%d,\"sealed\":%llu,\"event_id\":%llu,\"event_state\":%u,\"root\":\"%s\"}\n",
                   sample++, (int)getpid(),
                   (unsigned long long)reply.frames_ingested,
                   (unsigned long long)reply.frames_dropped,
                   reply.ring_count,
                   (unsigned long long)reply.last_seq,
                   reply.last_latency_us, reply.max_latency_us,
                   reply.active_event,
                   (unsigned long long)reply.events_sealed,
                   (unsigned long long)reply.event_id,
                   reply.state, root);
            fflush(stdout);
        } else {
            fprintf(stderr, "bb_dashboard: status failed: %s\n", strerror(errno));
        }
        name_close(coid);
        sleep(1);
    }
    return 0;
}
