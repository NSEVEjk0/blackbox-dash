#ifndef BB_COMMON_H
#define BB_COMMON_H

#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>
#include <time.h>

#include "blackbox_core.h"

#define BB_MEDIA_ROOT "/data/blackbox/media"

uint64_t bb_now_ns(void);
long bb_hash_file(const char *path, uint8_t out[BB_SHA256_SIZE]);
int bb_load_or_create_key(const char *path, uint8_t key[BB_SHA256_SIZE]);
int bb_mkdir_p(const char *path, unsigned mode);
int bb_write_all(int fd, const void *buffer, size_t length);
int bb_sync_path(const char *path);
int bb_write_pid_file(const char *path, pid_t pid);
int bb_read_pid_file(const char *path, pid_t *pid);
void bb_hex(const uint8_t *data, size_t length, char *out);
int bb_appendf(const char *path, const char *text);

#endif
