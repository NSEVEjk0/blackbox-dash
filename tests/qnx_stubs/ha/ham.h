#ifndef STUB_HA_HAM_H
#define STUB_HA_HAM_H

#include <sys/types.h>

#define HREARMAFTERRESTART 0x00000001u
#define CONDDEATH 1

typedef struct ham_entity ham_entity_t;
typedef struct ham_condition ham_condition_t;

int ham_connect(unsigned flags);
int ham_disconnect(unsigned flags);
ham_entity_t *ham_attach(const char *name, int node, pid_t pid, const char *line, unsigned flags);
ham_condition_t *ham_condition(ham_entity_t *entity, int type, const char *name, unsigned flags);
void *ham_action_restart(ham_condition_t *condition, const char *name, const char *path, unsigned flags);

#endif
