#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ha/ham.h>
#include <sys/neutrino.h>
#include <unistd.h>

#include "bb_common.h"

#define UI_CMD_DEFAULT "/proc/boot/bb_dashboard"
#define RECORDER_CMD_DEFAULT "/proc/boot/bb_recorder"
#define UI_PID_FILE "/data/blackbox/dashboard.pid"
#define RECORDER_PID_FILE "/data/blackbox/recorder.pid"

static int supervise(const char *entity_name, const char *cmd,
                     const char *pid_file, const char *condition_name)
{
    ham_entity_t *entity;
    ham_condition_t *condition;
    pid_t pid = 0;
    int attempts;

    for (attempts = 0; attempts < 20 && pid <= 0; ++attempts) {
        if (bb_read_pid_file(pid_file, &pid) != 0)
            sleep(1);
    }
    if (pid <= 0) {
        fprintf(stderr, "bb_ham: %s pid is unavailable\n", entity_name);
        return 1;
    }
    entity = ham_attach(entity_name, ND_LOCAL_NODE, pid, cmd, 0);
    if (!entity) {
        fprintf(stderr, "bb_ham: ham_attach(%s) failed: %s\n",
                entity_name, strerror(errno));
        return 1;
    }
    condition = ham_condition(entity, CONDDEATH, condition_name, HREARMAFTERRESTART);
    if (!condition || !ham_action_restart(condition, condition_name, cmd, HREARMAFTERRESTART)) {
        fprintf(stderr, "bb_ham: restart rule for %s failed: %s\n",
                entity_name, strerror(errno));
        return 1;
    }
    printf("bb_ham: %s pid %d is HAM-supervised\n", entity_name, (int)pid);
    return 0;
}

int main(void)
{
    const char *ui_cmd = getenv("BB_UI_CMD");
    const char *recorder_cmd = getenv("BB_RECORDER_CMD");
    int rc = 0;

    if (!ui_cmd || !ui_cmd[0])
        ui_cmd = UI_CMD_DEFAULT;
    if (!recorder_cmd || !recorder_cmd[0])
        recorder_cmd = RECORDER_CMD_DEFAULT;

    if (ham_connect(0) == -1) {
        fprintf(stderr, "bb_ham: cannot connect to ham: %s\n", strerror(errno));
        return 1;
    }

    if (supervise("blackbox-ui", ui_cmd, UI_PID_FILE, "ui-died") != 0)
        rc = 1;
    if (supervise("blackbox-recorder", recorder_cmd, RECORDER_PID_FILE,
                  "recorder-died") != 0)
        rc = 1;

    ham_disconnect(0);
    return rc;
}
