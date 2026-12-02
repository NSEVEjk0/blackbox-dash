#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ha/ham.h>
#include <sys/neutrino.h>
#include <unistd.h>

#include "bb_common.h"

#define UI_CMD_DEFAULT "/proc/boot/bb_dashboard"
#define UI_PID_FILE "/data/blackbox/dashboard.pid"

int main(void)
{
    ham_entity_t *entity;
    ham_condition_t *condition;
    const char *ui_cmd = getenv("BB_UI_CMD");
    pid_t pid = 0;
    int attempts;
    if (!ui_cmd || !ui_cmd[0])
        ui_cmd = UI_CMD_DEFAULT;
    for (attempts = 0; attempts < 20 && pid <= 0; ++attempts) {
        if (bb_read_pid_file(UI_PID_FILE, &pid) != 0)
            sleep(1);
    }
    if (pid <= 0) {
        fprintf(stderr, "bb_ham: dashboard pid is unavailable\n");
        return 1;
    }
    if (ham_connect(0) == -1) {
        fprintf(stderr, "bb_ham: cannot connect to ham: %s\n", strerror(errno));
        return 1;
    }
    entity = ham_attach("blackbox-ui", ND_LOCAL_NODE, pid, ui_cmd, 0);
    if (!entity) {
        fprintf(stderr, "bb_ham: ham_attach failed: %s\n", strerror(errno));
        ham_disconnect(0);
        return 1;
    }
    condition = ham_condition(entity, CONDDEATH, "ui-died", HREARMAFTERRESTART);
    if (!condition || !ham_action_restart(condition, "ui-restart", ui_cmd, HREARMAFTERRESTART)) {
        fprintf(stderr, "bb_ham: restart rule failed: %s\n", strerror(errno));
        ham_disconnect(0);
        return 1;
    }
    printf("bb_ham: dashboard pid %d is HAM-supervised\n", (int)pid);
    ham_disconnect(0);
    return 0;
}
