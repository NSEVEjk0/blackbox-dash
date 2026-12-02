#ifndef BLACKBOX_CORE_H
#define BLACKBOX_CORE_H

#include <stddef.h>
#include <stdint.h>

#include "bb_sha256.h"

#define BB_RING_CAPACITY 3000u
#define BB_EVENT_CAPACITY 3000u
#define BB_MAX_EVENTS 4u
#define BB_LABEL_MAX 32u
#define BB_FRAME_RECORD_SIZE 120u

typedef enum {
    BB_TRIGGER_MANUAL = 0,
    BB_TRIGGER_IMPACT = 1,
    BB_TRIGGER_PANIC = 2,
    BB_TRIGGER_TRAFFIC_STOP = 3
} bb_trigger_type;

typedef enum {
    BB_EVENT_SEALING = 0,
    BB_EVENT_SEALED = 1,
    BB_EVENT_FAILED = 2
} bb_event_state;

typedef struct {
    uint64_t seq;
    uint64_t ts_ns;
    uint32_t size_bytes;
    uint32_t latency_us;
    uint8_t digest[BB_SHA256_SIZE];
    uint8_t chain_before[BB_SHA256_SIZE];
    uint8_t mac[BB_SHA256_SIZE];
} bb_frame;

typedef struct {
    uint64_t id;
    uint64_t trigger_ts_ns;
    uint64_t sealed_ts_ns;
    uint64_t first_seq;
    uint64_t last_seq;
    uint64_t bytes;
    uint32_t pre_frames;
    uint32_t post_target;
    uint32_t post_remaining;
    uint32_t frame_count;
    uint32_t dropped_frames;
    uint32_t used;
    uint32_t state;
    uint32_t type;
    uint8_t root[BB_SHA256_SIZE];
    uint8_t initial_chain[BB_SHA256_SIZE];
    uint8_t manifest_mac[BB_SHA256_SIZE];
    char label[BB_LABEL_MAX];
    bb_frame frames[BB_EVENT_CAPACITY];
} bb_event;

typedef struct {
    uint64_t frames_ingested;
    uint64_t frames_dropped;
    uint64_t frames_evicted;
    uint64_t chain_updates;
    uint64_t events_started;
    uint64_t events_sealed;
    uint64_t last_seq;
    uint64_t last_ts_ns;
    uint32_t last_latency_us;
    uint32_t max_latency_us;
    uint32_t ring_count;
    uint32_t ring_head;
    int32_t active_event;
    uint8_t chain[BB_SHA256_SIZE];
} bb_stats;

typedef struct {
    uint32_t initialized;
    uint32_t event_cursor;
    uint64_t next_event_id;
    uint64_t last_seq;
    uint32_t have_last_seq;
    uint8_t device_key[BB_SHA256_SIZE];
    bb_frame ring[BB_RING_CAPACITY];
    uint32_t ring_head;
    uint32_t ring_count;
    uint8_t chain[BB_SHA256_SIZE];
    bb_stats stats;
    bb_event events[BB_MAX_EVENTS];
} bb_context;

int bb_init(const uint8_t device_key[BB_SHA256_SIZE]);
void bb_reset(void);
void bb_set_event_id_base(uint64_t base);

int bb_ingest_frame(uint64_t seq, uint64_t ts_ns,
                    const uint8_t digest[BB_SHA256_SIZE],
                    uint32_t size_bytes, uint32_t latency_us);

int bb_trigger(uint32_t type, uint64_t ts_ns, uint32_t pre_frames,
               uint32_t post_frames, const char *label);

int bb_verify_event(int event_index);
int bb_verify_event_with_digest(int event_index, uint32_t frame_index,
                                const uint8_t replacement_digest[BB_SHA256_SIZE]);

void bb_attestation_mac(const uint8_t key[BB_SHA256_SIZE],
                        uint64_t event_id, uint64_t first_seq,
                        uint64_t last_seq, uint64_t sealed_ts_ns,
                        uint32_t frame_count, uint32_t dropped_frames,
                        const uint8_t root[BB_SHA256_SIZE],
                        const uint8_t manifest_mac[BB_SHA256_SIZE],
                        uint8_t out[BB_SHA256_SIZE]);

uint64_t bb_stat_frames_ingested(void);
uint64_t bb_stat_frames_dropped(void);
uint64_t bb_stat_frames_evicted(void);
uint64_t bb_stat_events_sealed(void);
uint64_t bb_stat_last_seq(void);
uint64_t bb_stat_last_ts_ns(void);
uint32_t bb_stat_ring_count(void);
uint32_t bb_stat_ring_capacity(void);
uint32_t bb_stat_last_latency_us(void);
uint32_t bb_stat_max_latency_us(void);
int bb_stat_active_event(void);
void bb_copy_chain(uint8_t out[BB_SHA256_SIZE]);

int bb_event_count(void);
int bb_event_used(int event_index);
int bb_event_state_value(int event_index);
int bb_event_type_value(int event_index);
uint64_t bb_event_id(int event_index);
uint64_t bb_event_trigger_ts(int event_index);
uint64_t bb_event_sealed_ts(int event_index);
uint64_t bb_event_first_seq(int event_index);
uint64_t bb_event_last_seq(int event_index);
uint64_t bb_event_bytes(int event_index);
uint32_t bb_event_frame_count(int event_index);
uint32_t bb_event_dropped_frames(int event_index);
void bb_event_root(int event_index, uint8_t out[BB_SHA256_SIZE]);
void bb_event_manifest_mac(int event_index, uint8_t out[BB_SHA256_SIZE]);
void bb_event_initial_chain(int event_index, uint8_t out[BB_SHA256_SIZE]);
uint32_t bb_event_post_target(int event_index);
int bb_event_label(int event_index, char *out, int capacity);

int bb_copy_recent_frames(uint8_t *out, int max_frames);
int bb_copy_event_frames(int event_index, uint8_t *out, int max_frames);

#endif
