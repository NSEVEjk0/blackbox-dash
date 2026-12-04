#ifndef BB_IPC_H
#define BB_IPC_H

#include <stdint.h>

#include "blackbox_core.h"

#define BB_RECORDER_NAME "blackbox-recorder"
#define BB_SEALER_NAME "blackbox-sealer"

#define BB_MSG_FRAME 0x4241u
#define BB_MSG_TRIGGER 0x4242u
#define BB_MSG_STATUS 0x4243u
#define BB_MSG_SEAL 0x4244u
#define BB_MSG_COMMAND 0x4245u

#define BB_CMD_STATUS 1u
#define BB_CMD_CRASH 2u
#define BB_CMD_TRAFFIC_STOP 3u
#define BB_CMD_PANIC 4u
#define BB_CMD_SEAL_NOW 5u

typedef struct {
    uint16_t type;
    uint16_t flags;
    uint32_t size_bytes;
    uint32_t latency_us;
    uint64_t seq;
    uint64_t ts_ns;
    uint8_t digest[BB_SHA256_SIZE];
    char media_name[40];
} bb_frame_msg;

typedef struct {
    uint16_t type;
    uint16_t flags;
    uint32_t trigger_type;
    uint32_t pre_frames;
    uint32_t post_frames;
    uint32_t reserved;
    uint64_t ts_ns;
    char label[BB_LABEL_MAX];
} bb_trigger_msg;

typedef struct {
    uint16_t type;
    uint16_t flags;
    uint32_t command;
    uint32_t reserved;
    uint64_t ts_ns;
    char label[BB_LABEL_MAX];
} bb_command_msg;

typedef struct {
    uint16_t type;
    uint16_t flags;
    int32_t result;
    uint32_t event_index;
    uint64_t event_id;
    uint64_t trigger_ts_ns;
    uint64_t sealed_ts_ns;
    uint64_t event_first_seq;
    uint64_t event_last_seq;
    uint64_t bytes;
    uint32_t state;
    uint32_t trigger_type;
    uint32_t frame_count;
    uint32_t dropped_frames;
    uint64_t frames_ingested;
    uint64_t frames_dropped;
    uint64_t events_sealed;
    uint64_t last_seq;
    uint64_t last_ts_ns;
    uint32_t ring_count;
    uint32_t last_latency_us;
    uint32_t max_latency_us;
    int32_t active_event;
    uint8_t chain[BB_SHA256_SIZE];
    uint8_t root[BB_SHA256_SIZE];
    uint8_t manifest_mac[BB_SHA256_SIZE];
    char label[BB_LABEL_MAX];
} bb_status_reply;

typedef struct {
    uint16_t type;
    uint16_t flags;
    uint32_t reserved;
    uint64_t event_id;
    uint64_t first_seq;
    uint64_t last_seq;
    uint64_t sealed_ts_ns;
    uint32_t frame_count;
    uint32_t dropped_frames;
    uint8_t root[BB_SHA256_SIZE];
    uint8_t manifest_mac[BB_SHA256_SIZE];
} bb_seal_msg;

typedef struct {
    uint16_t type;
    uint16_t flags;
    int32_t result;
    uint32_t reserved;
    uint8_t seal_mac[BB_SHA256_SIZE];
} bb_seal_reply;

#endif
