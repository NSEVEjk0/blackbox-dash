#ifndef STUB_SYS_NEUTRINO_H
#define STUB_SYS_NEUTRINO_H

#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

#ifndef EOK
#define EOK 0
#endif

#define _PULSE_CODE_DISCONNECT 0x0c00
#define ND_LOCAL_NODE 0

struct _pulse {
    uint16_t type;
    uint16_t subtype;
    int16_t code;
    uint8_t zero[2];
    int32_t value;
    int32_t scoid;
};

typedef struct _name_attach {
    int chid;
    int rcvid;
} name_attach_t;

int ConnectDetach(int scoid);
int MsgReceive(int chid, void *msg, size_t bytes, void *info);
int MsgSend(int coid, const void *smsg, size_t sbytes, void *rmsg, size_t rbytes);
int MsgReply(int rcvid, int status, const void *msg, size_t bytes);
int MsgError(int rcvid, int status);

#endif
