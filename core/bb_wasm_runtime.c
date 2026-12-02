#include <stddef.h>
#include <stdint.h>

void *memcpy(void *restrict dest, const void *restrict src, size_t count) {
    unsigned char *out = (unsigned char *)dest;
    const unsigned char *in = (const unsigned char *)src;

    for (size_t i = 0; i < count; ++i) {
        out[i] = in[i];
    }
    return dest;
}

void *memmove(void *dest, const void *src, size_t count) {
    unsigned char *out = (unsigned char *)dest;
    const unsigned char *in = (const unsigned char *)src;
    uintptr_t out_addr = (uintptr_t)dest;
    uintptr_t in_addr = (uintptr_t)src;

    if (out_addr < in_addr) {
        for (size_t i = 0; i < count; ++i) {
            out[i] = in[i];
        }
    } else if (out_addr > in_addr) {
        for (size_t i = count; i > 0; --i) {
            out[i - 1] = in[i - 1];
        }
    }
    return dest;
}

void *memset(void *dest, int value, size_t count) {
    unsigned char *out = (unsigned char *)dest;

    for (size_t i = 0; i < count; ++i) {
        out[i] = (unsigned char)value;
    }
    return dest;
}

int memcmp(const void *left, const void *right, size_t count) {
    const unsigned char *a = (const unsigned char *)left;
    const unsigned char *b = (const unsigned char *)right;

    for (size_t i = 0; i < count; ++i) {
        if (a[i] != b[i]) {
            return (int)a[i] - (int)b[i];
        }
    }
    return 0;
}
