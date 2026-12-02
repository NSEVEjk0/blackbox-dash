#ifndef STUB_SYS_DISPATCH_H
#define STUB_SYS_DISPATCH_H

#include <sys/neutrino.h>

#define NAME_FLAG_ATTACH_GLOBAL 0x0002

name_attach_t *name_attach(void *dpp, const char *name, unsigned flags);
int name_detach(name_attach_t *attach, unsigned flags);
int name_open(const char *name, int flags);
int name_close(int coid);

#endif
