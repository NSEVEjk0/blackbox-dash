#include "blackbox_core.h"

static bb_context g_bb;

static void zero_bytes(void *ptr, size_t length)
{
    uint8_t *p = (uint8_t *)ptr;
    size_t i;
    for (i = 0; i < length; ++i)
        p[i] = 0;
}

static void copy_bytes(void *dst, const void *src, size_t length)
{
    uint8_t *d = (uint8_t *)dst;
    const uint8_t *s = (const uint8_t *)src;
    size_t i;
    for (i = 0; i < length; ++i)
        d[i] = s[i];
}

static int constant_time_equal(const uint8_t *a, const uint8_t *b, size_t length)
{
    uint8_t diff = 0;
    size_t i;
    for (i = 0; i < length; ++i)
        diff |= (uint8_t)(a[i] ^ b[i]);
    return diff == 0;
}

static void put_u64le(uint8_t out[8], uint64_t value)
{
    unsigned i;
    for (i = 0; i < 8; ++i)
        out[i] = (uint8_t)(value >> (i * 8u));
}

static void put_u32le(uint8_t out[4], uint32_t value)
{
    unsigned i;
    for (i = 0; i < 4; ++i)
        out[i] = (uint8_t)(value >> (i * 8u));
}

static void frame_mac(const bb_frame *frame, const uint8_t prev_chain[BB_SHA256_SIZE],
                      uint8_t out[BB_SHA256_SIZE])
{
    static const uint8_t domain[] = "BBD1/FRAME/v1";
    uint8_t header[24];
    bb_sha256_ctx ctx;

    put_u64le(header, frame->seq);
    put_u64le(header + 8, frame->ts_ns);
    put_u32le(header + 16, frame->size_bytes);
    put_u32le(header + 20, frame->latency_us);

    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, domain, sizeof(domain) - 1u);
    bb_sha256_update(&ctx, prev_chain, BB_SHA256_SIZE);
    bb_sha256_update(&ctx, header, sizeof(header));
    bb_sha256_update(&ctx, frame->digest, BB_SHA256_SIZE);
    bb_sha256_final(&ctx, out);

    bb_hmac_sha256(g_bb.device_key, sizeof(g_bb.device_key), out, BB_SHA256_SIZE, out);
}

static void chain_next(const uint8_t prev_chain[BB_SHA256_SIZE],
                       const uint8_t mac[BB_SHA256_SIZE],
                       uint8_t out[BB_SHA256_SIZE])
{
    bb_sha256_ctx ctx;
    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, prev_chain, BB_SHA256_SIZE);
    bb_sha256_update(&ctx, mac, BB_SHA256_SIZE);
    bb_sha256_final(&ctx, out);
}

static void copy_label(char *dst, const char *src)
{
    size_t i = 0;
    if (!src)
        src = "";
    while (i + 1u < BB_LABEL_MAX && src[i]) {
        dst[i] = src[i];
        ++i;
    }
    dst[i] = '\0';
}

static void manifest_mac(bb_event *event, uint8_t out[BB_SHA256_SIZE])
{
    static const uint8_t domain[] = "BBD1/MANIFEST/v1";
    uint8_t header[64];
    uint32_t dropped = 0u;
    bb_sha256_ctx ctx;

    if (event->frame_count > 0u) {
        uint64_t span = event->last_seq - event->first_seq + 1u;
        if (span > event->frame_count)
            dropped = (uint32_t)(span - event->frame_count);
    }

    put_u64le(header, event->id);
    put_u64le(header + 8, event->trigger_ts_ns);
    put_u64le(header + 16, event->first_seq);
    put_u64le(header + 24, event->last_seq);
    put_u64le(header + 32, event->bytes);
    put_u64le(header + 40, event->sealed_ts_ns);
    put_u32le(header + 48, event->type);
    put_u32le(header + 52, event->frame_count);
    put_u32le(header + 56, event->post_target);
    put_u32le(header + 60, dropped);

    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, domain, sizeof(domain) - 1u);
    bb_sha256_update(&ctx, header, sizeof(header));
    bb_sha256_update(&ctx, event->label, BB_LABEL_MAX);
    bb_sha256_update(&ctx, event->root, BB_SHA256_SIZE);
    bb_sha256_update(&ctx, event->initial_chain, BB_SHA256_SIZE);
    bb_sha256_final(&ctx, out);

    bb_hmac_sha256(g_bb.device_key, sizeof(g_bb.device_key), out, BB_SHA256_SIZE, out);
}

void bb_attestation_mac(const uint8_t key[BB_SHA256_SIZE],
                        uint64_t event_id, uint64_t first_seq,
                        uint64_t last_seq, uint64_t sealed_ts_ns,
                        uint32_t frame_count, uint32_t dropped_frames,
                        const uint8_t root[BB_SHA256_SIZE],
                        const uint8_t manifest_mac[BB_SHA256_SIZE],
                        uint8_t out[BB_SHA256_SIZE])
{
    static const uint8_t domain[] = "BBD1/QNX/SEAL/v2";
    uint8_t header[40];
    uint8_t digest[BB_SHA256_SIZE];
    bb_sha256_ctx ctx;

    if (!key || !root || !manifest_mac || !out)
        return;
    put_u64le(header, event_id);
    put_u64le(header + 8, first_seq);
    put_u64le(header + 16, last_seq);
    put_u64le(header + 24, sealed_ts_ns);
    put_u32le(header + 32, frame_count);
    put_u32le(header + 36, dropped_frames);

    bb_sha256_init(&ctx);
    bb_sha256_update(&ctx, domain, sizeof(domain) - 1u);
    bb_sha256_update(&ctx, header, sizeof(header));
    bb_sha256_update(&ctx, root, BB_SHA256_SIZE);
    bb_sha256_update(&ctx, manifest_mac, BB_SHA256_SIZE);
    bb_sha256_final(&ctx, digest);
    bb_hmac_sha256(key, BB_SHA256_SIZE, digest, sizeof(digest), out);
}

static void finalize_event(bb_event *event, uint64_t ts_ns)
{
    event->state = BB_EVENT_SEALED;
    event->sealed_ts_ns = ts_ns;
    event->post_remaining = 0;
    manifest_mac(event, event->manifest_mac);
    g_bb.stats.events_sealed++;
    g_bb.stats.active_event = -1;
}

static void append_event_frame(bb_event *event, const bb_frame *frame)
{
    if (event->frame_count >= BB_EVENT_CAPACITY)
        return;
    event->frames[event->frame_count] = *frame;
    event->frame_count++;
    event->last_seq = frame->seq;
    event->bytes += frame->size_bytes;
    copy_bytes(event->root, g_bb.chain, BB_SHA256_SIZE);

    if (event->post_remaining > 0u) {
        event->post_remaining--;
        if (event->post_remaining == 0u)
            finalize_event(event, frame->ts_ns);
    }
}

static void serialise_frame(const bb_frame *frame, uint8_t out[BB_FRAME_RECORD_SIZE])
{
    put_u64le(out, frame->seq);
    put_u64le(out + 8, frame->ts_ns);
    put_u32le(out + 16, frame->size_bytes);
    put_u32le(out + 20, frame->latency_us);
    copy_bytes(out + 24, frame->digest, BB_SHA256_SIZE);
    copy_bytes(out + 56, frame->chain_before, BB_SHA256_SIZE);
    copy_bytes(out + 88, frame->mac, BB_SHA256_SIZE);
}

int bb_init(const uint8_t device_key[BB_SHA256_SIZE])
{
    if (!device_key)
        return -1;
    zero_bytes(&g_bb, sizeof(g_bb));
    copy_bytes(g_bb.device_key, device_key, BB_SHA256_SIZE);
    g_bb.initialized = 1u;
    g_bb.stats.active_event = -1;
    g_bb.stats.ring_head = 0u;
    g_bb.next_event_id = 0x4242443100000000ull;
    return 0;
}

void bb_reset(void)
{
    uint8_t key[BB_SHA256_SIZE];
    copy_bytes(key, g_bb.device_key, BB_SHA256_SIZE);
    bb_init(key);
}

void bb_set_event_id_base(uint64_t base)
{
    if (base != 0u)
        g_bb.next_event_id = base;
}

int bb_ingest_frame(uint64_t seq, uint64_t ts_ns,
                    const uint8_t digest[BB_SHA256_SIZE],
                    uint32_t size_bytes, uint32_t latency_us)
{
    bb_frame *frame;
    uint32_t index;
    int active;

    if (!g_bb.initialized || !digest)
        return -1;

    if (g_bb.have_last_seq && seq != g_bb.last_seq + 1u) {
        if (seq > g_bb.last_seq + 1u)
            g_bb.stats.frames_dropped += seq - g_bb.last_seq - 1u;
    }

    index = g_bb.ring_head;
    frame = &g_bb.ring[index];
    frame->seq = seq;
    frame->ts_ns = ts_ns;
    frame->size_bytes = size_bytes;
    frame->latency_us = latency_us;
    copy_bytes(frame->digest, digest, BB_SHA256_SIZE);
    copy_bytes(frame->chain_before, g_bb.chain, BB_SHA256_SIZE);
    frame_mac(frame, g_bb.chain, frame->mac);
    chain_next(g_bb.chain, frame->mac, g_bb.chain);

    g_bb.ring_head = (g_bb.ring_head + 1u) % BB_RING_CAPACITY;
    if (g_bb.ring_count < BB_RING_CAPACITY)
        g_bb.ring_count++;
    else
        g_bb.stats.frames_evicted++;

    g_bb.last_seq = seq;
    g_bb.have_last_seq = 1u;
    g_bb.stats.frames_ingested++;
    g_bb.stats.chain_updates++;
    g_bb.stats.last_seq = seq;
    g_bb.stats.last_ts_ns = ts_ns;
    g_bb.stats.last_latency_us = latency_us;
    if (latency_us > g_bb.stats.max_latency_us)
        g_bb.stats.max_latency_us = latency_us;
    g_bb.stats.ring_count = g_bb.ring_count;
    g_bb.stats.ring_head = g_bb.ring_head;
    copy_bytes(g_bb.stats.chain, g_bb.chain, BB_SHA256_SIZE);

    active = g_bb.stats.active_event;
    if (active >= 0) {
        bb_event *event = &g_bb.events[active];
        if (event->used && event->state == BB_EVENT_SEALING)
            append_event_frame(event, frame);
    }

    return 0;
}

int bb_trigger(uint32_t type, uint64_t ts_ns, uint32_t pre_frames,
               uint32_t post_frames, const char *label)
{
    bb_event *event;
    int slot;
    uint32_t available;
    uint32_t i;
    uint32_t start;

    if (!g_bb.initialized)
        return -1;
    if (g_bb.stats.active_event >= 0)
        return -2;
    if (pre_frames > BB_EVENT_CAPACITY)
        pre_frames = BB_EVENT_CAPACITY;
    if (post_frames > BB_EVENT_CAPACITY)
        post_frames = BB_EVENT_CAPACITY;

    slot = (int)(g_bb.event_cursor % BB_MAX_EVENTS);
    g_bb.event_cursor++;
    event = &g_bb.events[slot];
    zero_bytes(event, sizeof(*event));

    event->used = 1u;
    event->state = BB_EVENT_SEALING;
    event->type = type;
    event->trigger_ts_ns = ts_ns;
    event->post_target = post_frames;
    event->post_remaining = post_frames;
    event->id = g_bb.next_event_id + g_bb.stats.events_started;
    copy_label(event->label, label);

    available = g_bb.ring_count < pre_frames ? g_bb.ring_count : pre_frames;
    event->pre_frames = available;
    start = (g_bb.ring_head + BB_RING_CAPACITY - available) % BB_RING_CAPACITY;
    for (i = 0; i < available; ++i) {
        uint32_t idx = (start + i) % BB_RING_CAPACITY;
        event->frames[i] = g_bb.ring[idx];
        event->bytes += g_bb.ring[idx].size_bytes;
        if (g_bb.ring[idx].seq > event->last_seq || i == 0u)
            event->last_seq = g_bb.ring[idx].seq;
    }
    event->frame_count = available;
    event->first_seq = available ? event->frames[0].seq : 0u;
    if (available) {
        copy_bytes(event->initial_chain, event->frames[0].chain_before, BB_SHA256_SIZE);
    } else {
        copy_bytes(event->initial_chain, g_bb.chain, BB_SHA256_SIZE);
    }
    copy_bytes(event->root, g_bb.chain, BB_SHA256_SIZE);

    g_bb.stats.events_started++;
    g_bb.stats.active_event = slot;
    if (post_frames == 0u)
        finalize_event(event, ts_ns);
    return slot;
}

static int recompute_event_root(int event_index, const uint8_t *replacement_digest,
                                uint32_t replacement_index,
                                uint8_t out_root[BB_SHA256_SIZE])
{
    bb_event *event;
    bb_frame frame;
    uint8_t chain[BB_SHA256_SIZE];
    uint8_t mac[BB_SHA256_SIZE];
    uint32_t i;

    if (event_index < 0 || event_index >= (int)BB_MAX_EVENTS)
        return -1;
    event = &g_bb.events[event_index];
    if (!event->used || event->frame_count == 0u)
        return -1;

    copy_bytes(chain, event->initial_chain, BB_SHA256_SIZE);
    for (i = 0; i < event->frame_count; ++i) {
        frame = event->frames[i];
        if (!constant_time_equal(frame.chain_before, chain, BB_SHA256_SIZE))
            return 0;
        if (replacement_digest && i == replacement_index)
            copy_bytes(frame.digest, replacement_digest, BB_SHA256_SIZE);
        frame_mac(&frame, chain, mac);
        if (!constant_time_equal(mac, frame.mac, BB_SHA256_SIZE))
            return 0;
        chain_next(chain, mac, chain);
    }
    copy_bytes(out_root, chain, BB_SHA256_SIZE);
    return 1;
}

int bb_verify_event(int event_index)
{
    bb_event *event;
    uint8_t root[BB_SHA256_SIZE];
    uint8_t mac[BB_SHA256_SIZE];
    int rc;

    if (event_index < 0 || event_index >= (int)BB_MAX_EVENTS)
        return 0;
    event = &g_bb.events[event_index];
    if (!event->used || event->state != BB_EVENT_SEALED)
        return 0;
    rc = recompute_event_root(event_index, 0, 0, root);
    if (rc != 1 || !constant_time_equal(root, event->root, BB_SHA256_SIZE))
        return 0;
    manifest_mac(event, mac);
    return constant_time_equal(mac, event->manifest_mac, BB_SHA256_SIZE);
}

int bb_verify_event_with_digest(int event_index, uint32_t frame_index,
                                const uint8_t replacement_digest[BB_SHA256_SIZE])
{
    bb_event *event;
    uint8_t root[BB_SHA256_SIZE];
    int rc;

    if (!replacement_digest || event_index < 0 || event_index >= (int)BB_MAX_EVENTS)
        return 0;
    event = &g_bb.events[event_index];
    if (!event->used || frame_index >= event->frame_count)
        return 0;

    rc = recompute_event_root(event_index, replacement_digest, frame_index, root);
    if (rc != 1)
        return 0;
    return constant_time_equal(root, event->root, BB_SHA256_SIZE);
}

uint64_t bb_stat_frames_ingested(void) { return g_bb.stats.frames_ingested; }
uint64_t bb_stat_frames_dropped(void) { return g_bb.stats.frames_dropped; }
uint64_t bb_stat_frames_evicted(void) { return g_bb.stats.frames_evicted; }
uint64_t bb_stat_events_sealed(void) { return g_bb.stats.events_sealed; }
uint64_t bb_stat_last_seq(void) { return g_bb.stats.last_seq; }
uint64_t bb_stat_last_ts_ns(void) { return g_bb.stats.last_ts_ns; }
uint32_t bb_stat_ring_count(void) { return g_bb.stats.ring_count; }
uint32_t bb_stat_ring_capacity(void) { return BB_RING_CAPACITY; }
uint32_t bb_stat_last_latency_us(void) { return g_bb.stats.last_latency_us; }
uint32_t bb_stat_max_latency_us(void) { return g_bb.stats.max_latency_us; }
int bb_stat_active_event(void) { return g_bb.stats.active_event; }
void bb_copy_chain(uint8_t out[BB_SHA256_SIZE])
{
    if (out)
        copy_bytes(out, g_bb.chain, BB_SHA256_SIZE);
}

int bb_event_count(void) { return (int)BB_MAX_EVENTS; }
int bb_event_used(int event_index)
{
    return event_index >= 0 && event_index < (int)BB_MAX_EVENTS && g_bb.events[event_index].used != 0u;
}
int bb_event_state_value(int event_index)
{
    return bb_event_used(event_index) ? (int)g_bb.events[event_index].state : -1;
}
int bb_event_type_value(int event_index)
{
    return bb_event_used(event_index) ? (int)g_bb.events[event_index].type : -1;
}
uint64_t bb_event_id(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].id : 0u;
}
uint64_t bb_event_trigger_ts(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].trigger_ts_ns : 0u;
}
uint64_t bb_event_sealed_ts(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].sealed_ts_ns : 0u;
}
uint64_t bb_event_first_seq(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].first_seq : 0u;
}
uint64_t bb_event_last_seq(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].last_seq : 0u;
}
uint64_t bb_event_bytes(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].bytes : 0u;
}
uint32_t bb_event_frame_count(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].frame_count : 0u;
}
uint32_t bb_event_dropped_frames(int event_index)
{
    if (!bb_event_used(event_index) || g_bb.events[event_index].frame_count == 0u)
        return 0u;
    {
        bb_event *event = &g_bb.events[event_index];
        uint64_t span = event->last_seq - event->first_seq + 1u;
        return span > event->frame_count ? (uint32_t)(span - event->frame_count) : 0u;
    }
}
void bb_event_root(int event_index, uint8_t out[BB_SHA256_SIZE])
{
    if (out) {
        if (bb_event_used(event_index))
            copy_bytes(out, g_bb.events[event_index].root, BB_SHA256_SIZE);
        else
            zero_bytes(out, BB_SHA256_SIZE);
    }
}
void bb_event_manifest_mac(int event_index, uint8_t out[BB_SHA256_SIZE])
{
    if (out) {
        if (bb_event_used(event_index))
            copy_bytes(out, g_bb.events[event_index].manifest_mac, BB_SHA256_SIZE);
        else
            zero_bytes(out, BB_SHA256_SIZE);
    }
}
void bb_event_initial_chain(int event_index, uint8_t out[BB_SHA256_SIZE])
{
    if (out) {
        if (bb_event_used(event_index))
            copy_bytes(out, g_bb.events[event_index].initial_chain, BB_SHA256_SIZE);
        else
            zero_bytes(out, BB_SHA256_SIZE);
    }
}
uint32_t bb_event_post_target(int event_index)
{
    return bb_event_used(event_index) ? g_bb.events[event_index].post_target : 0u;
}
int bb_event_label(int event_index, char *out, int capacity)
{
    int i;
    if (!out || capacity <= 0 || !bb_event_used(event_index))
        return 0;
    for (i = 0; i + 1 < capacity && g_bb.events[event_index].label[i]; ++i)
        out[i] = g_bb.events[event_index].label[i];
    out[i] = '\0';
    return i;
}

int bb_copy_recent_frames(uint8_t *out, int max_frames)
{
    int count;
    int i;
    uint32_t start;
    if (!out || max_frames <= 0)
        return 0;
    count = (int)(g_bb.ring_count < (uint32_t)max_frames ? g_bb.ring_count : (uint32_t)max_frames);
    start = (g_bb.ring_head + BB_RING_CAPACITY - (uint32_t)count) % BB_RING_CAPACITY;
    for (i = 0; i < count; ++i)
        serialise_frame(&g_bb.ring[(start + (uint32_t)i) % BB_RING_CAPACITY], out + i * BB_FRAME_RECORD_SIZE);
    return count;
}

int bb_copy_event_frames(int event_index, uint8_t *out, int max_frames)
{
    int count;
    int i;
    if (!out || max_frames <= 0 || !bb_event_used(event_index))
        return 0;
    count = (int)(g_bb.events[event_index].frame_count < (uint32_t)max_frames
                      ? g_bb.events[event_index].frame_count
                      : (uint32_t)max_frames);
    for (i = 0; i < count; ++i)
        serialise_frame(&g_bb.events[event_index].frames[i], out + i * BB_FRAME_RECORD_SIZE);
    return count;
}
