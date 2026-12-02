#include "bb_sha256.h"

static const uint32_t K[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u,
    0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u,
    0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu,
    0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u,
    0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u,
    0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u,
    0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u,
    0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u,
    0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

static uint32_t rotr32(uint32_t value, unsigned shift)
{
    return (value >> shift) | (value << (32u - shift));
}

static void store_be32(uint8_t *dst, uint32_t value)
{
    dst[0] = (uint8_t)(value >> 24);
    dst[1] = (uint8_t)(value >> 16);
    dst[2] = (uint8_t)(value >> 8);
    dst[3] = (uint8_t)value;
}

static uint32_t load_be32(const uint8_t *src)
{
    return ((uint32_t)src[0] << 24) |
           ((uint32_t)src[1] << 16) |
           ((uint32_t)src[2] << 8) |
           (uint32_t)src[3];
}

static void transform(bb_sha256_ctx *ctx, const uint8_t block[64])
{
    uint32_t w[64];
    uint32_t a, b, c, d, e, f, g, h;
    unsigned i;

    for (i = 0; i < 16; ++i)
        w[i] = load_be32(block + i * 4u);
    for (i = 16; i < 64; ++i) {
        uint32_t s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
        uint32_t s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }

    a = ctx->state[0];
    b = ctx->state[1];
    c = ctx->state[2];
    d = ctx->state[3];
    e = ctx->state[4];
    f = ctx->state[5];
    g = ctx->state[6];
    h = ctx->state[7];

    for (i = 0; i < 64; ++i) {
        uint32_t s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
        uint32_t ch = (e & f) ^ ((~e) & g);
        uint32_t t1 = h + s1 + ch + K[i] + w[i];
        uint32_t s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
        uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
        uint32_t t2 = s0 + maj;

        h = g;
        g = f;
        f = e;
        e = d + t1;
        d = c;
        c = b;
        b = a;
        a = t1 + t2;
    }

    ctx->state[0] += a;
    ctx->state[1] += b;
    ctx->state[2] += c;
    ctx->state[3] += d;
    ctx->state[4] += e;
    ctx->state[5] += f;
    ctx->state[6] += g;
    ctx->state[7] += h;
}

void bb_sha256_init(bb_sha256_ctx *ctx)
{
    ctx->state[0] = 0x6a09e667u;
    ctx->state[1] = 0xbb67ae85u;
    ctx->state[2] = 0x3c6ef372u;
    ctx->state[3] = 0xa54ff53au;
    ctx->state[4] = 0x510e527fu;
    ctx->state[5] = 0x9b05688cu;
    ctx->state[6] = 0x1f83d9abu;
    ctx->state[7] = 0x5be0cd19u;
    ctx->bit_count = 0;
    ctx->block_used = 0;
}

void bb_sha256_update(bb_sha256_ctx *ctx, const void *data, size_t length)
{
    const uint8_t *bytes = (const uint8_t *)data;

    ctx->bit_count += (uint64_t)length * 8u;
    while (length > 0) {
        size_t space = BB_SHA256_BLOCK_SIZE - ctx->block_used;
        size_t take = length < space ? length : space;
        size_t i;
        for (i = 0; i < take; ++i)
            ctx->block[ctx->block_used + i] = bytes[i];
        ctx->block_used += take;
        bytes += take;
        length -= take;
        if (ctx->block_used == BB_SHA256_BLOCK_SIZE) {
            transform(ctx, ctx->block);
            ctx->block_used = 0;
        }
    }
}

void bb_sha256_final(bb_sha256_ctx *ctx, uint8_t out[BB_SHA256_SIZE])
{
    uint64_t bits = ctx->bit_count;
    unsigned i;

    ctx->block[ctx->block_used++] = 0x80u;
    if (ctx->block_used > 56u) {
        while (ctx->block_used < 64u)
            ctx->block[ctx->block_used++] = 0;
        transform(ctx, ctx->block);
        ctx->block_used = 0;
    }
    while (ctx->block_used < 56u)
        ctx->block[ctx->block_used++] = 0;
    for (i = 0; i < 8; ++i)
        ctx->block[63u - i] = (uint8_t)(bits >> (i * 8u));
    transform(ctx, ctx->block);

    for (i = 0; i < 8; ++i)
        store_be32(out + i * 4u, ctx->state[i]);
}

void bb_sha256(const void *data, size_t length, uint8_t out[BB_SHA256_SIZE])
{
    bb_sha256_ctx ctx;
    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, data, length);
    bb_sha256_final(&ctx, out);
}

void bb_hmac_sha256_two(const void *key, size_t key_len,
                        const void *data1, size_t data1_len,
                        const void *data2, size_t data2_len,
                        uint8_t out[BB_SHA256_SIZE])
{
    uint8_t key_block[BB_SHA256_BLOCK_SIZE];
    uint8_t inner[BB_SHA256_SIZE];
    uint8_t outer[BB_SHA256_SIZE];
    bb_sha256_ctx ctx;
    size_t i;

    for (i = 0; i < BB_SHA256_BLOCK_SIZE; ++i)
        key_block[i] = 0;
    if (key_len > BB_SHA256_BLOCK_SIZE) {
        bb_sha256(key, key_len, key_block);
    } else {
        for (i = 0; i < key_len; ++i)
            key_block[i] = ((const uint8_t *)key)[i];
    }

    for (i = 0; i < BB_SHA256_BLOCK_SIZE; ++i)
        key_block[i] ^= 0x36u;
    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, key_block, sizeof(key_block));
    if (data1_len)
        bb_sha256_update(&ctx, data1, data1_len);
    if (data2_len)
        bb_sha256_update(&ctx, data2, data2_len);
    bb_sha256_final(&ctx, inner);

    for (i = 0; i < BB_SHA256_BLOCK_SIZE; ++i)
        key_block[i] ^= (0x36u ^ 0x5cu);
    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, key_block, sizeof(key_block));
    bb_sha256_update(&ctx, inner, sizeof(inner));
    bb_sha256_final(&ctx, outer);

    for (i = 0; i < BB_SHA256_SIZE; ++i)
        out[i] = outer[i];
}

void bb_hmac_sha256(const void *key, size_t key_len,
                    const void *data, size_t data_len,
                    uint8_t out[BB_SHA256_SIZE])
{
    bb_hmac_sha256_two(key, key_len, data, data_len, 0, 0, out);
}
