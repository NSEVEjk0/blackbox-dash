#include <errno.h>
#include <stddef.h>
#include <string.h>
#include <sys/dispatch.h>
#include <ha/ham.h>

name_attach_t *name_attach(void *dpp, const char *name, unsigned flags)
{
    static name_attach_t attach;
    (void)dpp;
    (void)name;
    (void)flags;
    attach.chid = 1;
    return &attach;
}

int name_detach(name_attach_t *attach, unsigned flags)
{
    (void)attach;
    (void)flags;
    return 0;
}

int name_open(const char *name, int flags)
{
    (void)name;
    (void)flags;
    return 1;
}

int name_close(int coid)
{
    (void)coid;
    return 0;
}

int ConnectDetach(int scoid)
{
    (void)scoid;
    return 0;
}

int MsgReceive(int chid, void *msg, size_t bytes, void *info)
{
    (void)chid;
    (void)msg;
    (void)bytes;
    (void)info;
    return -1;
}

int MsgSend(int coid, const void *smsg, size_t sbytes, void *rmsg, size_t rbytes)
{
    (void)coid;
    (void)smsg;
    (void)sbytes;
    (void)rmsg;
    (void)rbytes;
    return -1;
}

int MsgReply(int rcvid, int status, const void *msg, size_t bytes)
{
    (void)rcvid;
    (void)status;
    (void)msg;
    (void)bytes;
    return 0;
}

int MsgError(int rcvid, int status)
{
    (void)rcvid;
    (void)status;
    return 0;
}

int ham_connect(unsigned flags)
{
    (void)flags;
    return 0;
}

int ham_disconnect(unsigned flags)
{
    (void)flags;
    return 0;
}

ham_entity_t *ham_attach(const char *name, int node, pid_t pid, const char *line, unsigned flags)
{
    (void)name;
    (void)node;
    (void)pid;
    (void)line;
    (void)flags;
    return (ham_entity_t *)1;
}

ham_condition_t *ham_condition(ham_entity_t *entity, int type, const char *name, unsigned flags)
{
    (void)entity;
    (void)type;
    (void)name;
    (void)flags;
    return (ham_condition_t *)1;
}

void *ham_action_restart(ham_condition_t *condition, const char *name, const char *path, unsigned flags)
{
    (void)condition;
    (void)name;
    (void)path;
    (void)flags;
    return (void *)1;
}
