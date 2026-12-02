#ifndef BB_SHA256_H
#define BB_SHA256_H

#include <stddef.h>
#include <stdint.h>

#define BB_SHA256_SIZE 32
#define BB_SHA256_BLOCK_SIZE 64

typedef struct {
    uint32_t state[8];
    uint64_t bit_count;
    uint8_t block[BB_SHA256_BLOCK_SIZE];
    size_t block_used;
} bb_sha256_ctx;

void bb_sha256_init(bb_sha256_ctx *ctx);
void bb_sha256_update(bb_sha256_ctx *ctx, const void *data, size_t length);
void bb_sha256_final(bb_sha256_ctx *ctx, uint8_t out[BB_SHA256_SIZE]);
void bb_sha256(const void *data, size_t length, uint8_t out[BB_SHA256_SIZE]);

void bb_hmac_sha256(const void *key, size_t key_len,
                    const void *data, size_t data_len,
                    uint8_t out[BB_SHA256_SIZE]);

void bb_hmac_sha256_two(const void *key, size_t key_len,
                        const void *data1, size_t data1_len,
                        const void *data2, size_t data2_len,
                        uint8_t out[BB_SHA256_SIZE]);

#endif
