#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "../core/blackbox_core.h"

static void hex(const uint8_t *data, size_t len, char *out)
{
    static const char digits[] = "0123456789abcdef";
    size_t i;
    for (i = 0; i < len; ++i) {
        out[i * 2] = digits[data[i] >> 4];
        out[i * 2 + 1] = digits[data[i] & 15];
    }
    out[len * 2] = '\0';
}

static void test_sha256(void)
{
    uint8_t digest[32];
    char out[65];
    const char *abc = "abc";
    const char *expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    bb_sha256(abc, 3, digest);
    hex(digest, sizeof(digest), out);
    assert(strcmp(out, expected) == 0);
}

static void test_hmac(void)
{
    uint8_t digest[32];
    char out[65];
    const char *key = "key";
    const char *data = "The quick brown fox jumps over the lazy dog";
    const char *expected = "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8";

    bb_hmac_sha256(key, 3, data, strlen(data), digest);
    hex(digest, sizeof(digest), out);
    assert(strcmp(out, expected) == 0);
}

static void feed(uint64_t first, uint32_t count)
{
    uint32_t i;
    for (i = 0; i < count; ++i) {
        uint8_t digest[32];
        uint64_t seq = first + i;
        size_t j;
        for (j = 0; j < sizeof(digest); ++j)
            digest[j] = (uint8_t)(seq + j * 17u);
        assert(bb_ingest_frame(seq, seq * 33333333ull, digest, 188u, 700u) == 0);
    }
}

static void test_event_chain(void)
{
    static const uint8_t key[32] = {1, 2, 3, 4};
    int event_index;

    assert(bb_init(key) == 0);
    feed(1, 90);
    event_index = bb_trigger(BB_TRIGGER_IMPACT, 91ull * 33333333ull, 30, 10, "4.5G impact");
    assert(event_index >= 0);
    assert(bb_event_used(event_index));
    assert(bb_event_state_value(event_index) == BB_EVENT_SEALING);
    assert(bb_event_frame_count(event_index) == 30u);
    assert(bb_event_dropped_frames(event_index) == 0u);
    assert(bb_verify_event(event_index) == 0);

    feed(91, 10);
    assert(bb_event_state_value(event_index) == BB_EVENT_SEALED);
    assert(bb_event_frame_count(event_index) == 40u);
    assert(bb_event_dropped_frames(event_index) == 0u);
    assert(bb_verify_event(event_index) == 1);

    {
        uint8_t replacement[32];
        memset(replacement, 0xa5, sizeof(replacement));
        assert(bb_verify_event_with_digest(event_index, 5, replacement) == 0);
    }
}

static void test_ring_and_gap(void)
{
    static const uint8_t key[32] = {9, 8, 7, 6};
    uint8_t digest[32];
    uint64_t before;

    assert(bb_init(key) == 0);
    memset(digest, 0x33, sizeof(digest));
    assert(bb_ingest_frame(1, 1, digest, 100, 400) == 0);
    assert(bb_ingest_frame(4, 4, digest, 100, 600) == 0);
    assert(bb_stat_frames_dropped() == 2u);
    assert(bb_stat_ring_count() == 2u);
    assert(bb_stat_last_seq() == 4u);
    assert(bb_stat_max_latency_us() == 600u);

    before = bb_stat_frames_evicted();
    feed(5, BB_RING_CAPACITY + 5u);
    assert(bb_stat_frames_evicted() > before);
    assert(bb_stat_ring_count() == BB_RING_CAPACITY);
}

static void test_post_roll_zero(void)
{
    static const uint8_t key[32] = {0};
    int event_index;

    assert(bb_init(key) == 0);
    feed(1, 3);
    event_index = bb_trigger(BB_TRIGGER_TRAFFIC_STOP, 4, 3, 0, "traffic stop");
    assert(event_index >= 0);
    assert(bb_event_state_value(event_index) == BB_EVENT_SEALED);
    assert(bb_event_frame_count(event_index) == 3u);
    assert(bb_verify_event(event_index) == 1);
}

static void test_attestation_vector(void)
{
    static const char expected[] = "105d658f834ea84081118b99a98778370546f389b419732ecc7a08b832989447";
    const char *key = "BBD1/QNX/EVIDENCE/2026-12-02/DEM";
    uint8_t root[32];
    uint8_t manifest[32];
    uint8_t mac[32];
    char out[65];

    memset(root, 0x11, sizeof(root));
    memset(manifest, 0x22, sizeof(manifest));
    bb_attestation_mac((const uint8_t *)key, 0x4242443100000001ull, 100u, 139u,
                       1790000000000000000ull, 40u, 0u, root, manifest, mac);
    hex(mac, sizeof(mac), out);
    assert(strcmp(out, expected) == 0);
}

int main(void)
{
    test_sha256();
    test_hmac();
    test_event_chain();
    test_ring_and_gap();
    test_post_roll_zero();
    test_attestation_vector();
    puts("core tests: ok");
    return 0;
}
