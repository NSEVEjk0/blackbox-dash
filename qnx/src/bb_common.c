#include "bb_common.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#include "bb_sha256.h"

static int read_key_file(const char *path, uint8_t key[BB_SHA256_SIZE])
{
    int fd = open(path, O_RDONLY);
    ssize_t got;
    if (fd < 0)
        return -1;
    got = read(fd, key, BB_SHA256_SIZE);
    close(fd);
    return got == (ssize_t)BB_SHA256_SIZE ? 0 : -1;
}

static int sync_parent_dir(const char *path)
{
    char dir[512];
    char *slash;
    size_t length;
    if (!path)
        return -1;
    length = strlen(path);
    if (length == 0u || length >= sizeof(dir))
        return -1;
    memcpy(dir, path, length + 1u);
    slash = strrchr(dir, '/');
    if (!slash)
        return bb_sync_path(".");
    if (slash == dir)
        slash[1] = '\0';
    else
        *slash = '\0';
    return bb_sync_path(dir);
}

uint64_t bb_now_ns(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0)
        return 0;
    return (uint64_t)ts.tv_sec * 1000000000ull + (uint64_t)ts.tv_nsec;
}

long bb_hash_file(const char *path, uint8_t out[BB_SHA256_SIZE])
{
    int fd;
    uint8_t buf[4096];
    long total = 0;
    ssize_t n;
    bb_sha256_ctx ctx;

    if (!path || !out)
        return -1;
    fd = open(path, O_RDONLY);
    if (fd < 0)
        return -1;
    bb_sha256_init(&ctx);
    while ((n = read(fd, buf, sizeof(buf))) > 0) {
        bb_sha256_update(&ctx, buf, (size_t)n);
        total += n;
    }
    close(fd);
    if (n < 0)
        return -1;
    bb_sha256_final(&ctx, out);
    return total;
}

int bb_load_or_create_key(const char *path, uint8_t key[BB_SHA256_SIZE])
{
    int fd;
    ssize_t got;
    uint8_t seed[128];
    char tmp[320];
    int saved_errno;

    if (!path || !key)
        return -1;
    if (read_key_file(path, key) == 0)
        return 0;
    fd = open(path, O_RDONLY);
    if (fd >= 0)
        close(fd);
    if (errno != ENOENT)
        return -1;

    fd = open("/dev/urandom", O_RDONLY);
    if (fd < 0)
        return -1;
    got = read(fd, seed, sizeof(seed));
    close(fd);
    if (got != (ssize_t)sizeof(seed))
        return -1;
    bb_sha256(seed, sizeof(seed), key);

    if (snprintf(tmp, sizeof(tmp), "%s.tmp.%d", path, (int)getpid()) >= (int)sizeof(tmp))
        return -1;
    fd = open(tmp, O_WRONLY | O_CREAT | O_EXCL, 0600);
    if (fd < 0)
        return -1;
    if (bb_write_all(fd, key, BB_SHA256_SIZE) != 0 || fsync(fd) != 0) {
        close(fd);
        unlink(tmp);
        return -1;
    }
    close(fd);
    if (link(tmp, path) != 0) {
        saved_errno = errno;
        unlink(tmp);
        if (saved_errno == EEXIST)
            return read_key_file(path, key);
        return -1;
    }
    unlink(tmp);
    sync_parent_dir(path);
    return 0;
}

int bb_mkdir_p(const char *path, unsigned mode)
{
    char tmp[512];
    size_t len;
    size_t i;

    if (!path)
        return -1;
    len = strlen(path);
    if (len == 0 || len >= sizeof(tmp))
        return -1;
    memcpy(tmp, path, len + 1u);
    if (tmp[len - 1] == '/')
        tmp[len - 1] = '\0';
    for (i = 1; tmp[i]; ++i) {
        if (tmp[i] == '/') {
            tmp[i] = '\0';
            if (mkdir(tmp, mode) != 0 && errno != EEXIST)
                return -1;
            tmp[i] = '/';
        }
    }
    if (mkdir(tmp, mode) != 0 && errno != EEXIST)
        return -1;
    return 0;
}

int bb_write_all(int fd, const void *buffer, size_t length)
{
    const uint8_t *ptr = (const uint8_t *)buffer;
    while (length > 0) {
        ssize_t written = write(fd, ptr, length);
        if (written <= 0)
            return -1;
        ptr += written;
        length -= (size_t)written;
    }
    return 0;
}

int bb_sync_path(const char *path)
{
    int fd = open(path, O_RDONLY);
    if (fd < 0)
        return -1;
    if (fsync(fd) != 0) {
        close(fd);
        return -1;
    }
    close(fd);
    return 0;
}

int bb_write_pid_file(const char *path, pid_t pid)
{
    char line[48];
    int fd;
    int length;
    if (!path)
        return -1;
    length = snprintf(line, sizeof(line), "%d\n", (int)pid);
    if (length <= 0 || length >= (int)sizeof(line))
        return -1;
    fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (fd < 0)
        return -1;
    if (bb_write_all(fd, line, (size_t)length) != 0 || fsync(fd) != 0) {
        close(fd);
        return -1;
    }
    close(fd);
    return sync_parent_dir(path);
}

int bb_read_pid_file(const char *path, pid_t *pid)
{
    char line[48];
    ssize_t got;
    long value;
    char *end = NULL;
    int fd;
    if (!path || !pid)
        return -1;
    fd = open(path, O_RDONLY);
    if (fd < 0)
        return -1;
    got = read(fd, line, sizeof(line) - 1u);
    close(fd);
    if (got <= 0)
        return -1;
    line[got] = '\0';
    value = strtol(line, &end, 10);
    if (end == line || value <= 0L)
        return -1;
    *pid = (pid_t)value;
    return 0;
}

void bb_hex(const uint8_t *data, size_t length, char *out)
{
    static const char digits[] = "0123456789abcdef";
    size_t i;
    for (i = 0; i < length; ++i) {
        out[i * 2] = digits[data[i] >> 4];
        out[i * 2 + 1] = digits[data[i] & 0x0fu];
    }
    out[length * 2] = '\0';
}

int bb_appendf(const char *path, const char *text)
{
    int fd = open(path, O_WRONLY | O_CREAT | O_APPEND, 0600);
    int rc;
    if (fd < 0)
        return -1;
    rc = bb_write_all(fd, text, strlen(text));
    if (rc == 0)
        fsync(fd);
    close(fd);
    return rc;
}
