#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "../core/blackbox_core.h"

static void hex(const uint8_t *data, size_t length, char *out)
{
    static const char digits[] = "0123456789abcdef";
    size_t i;
    for (i = 0; i < length; ++i) {
        out[i * 2] = digits[data[i] >> 4];
        out[i * 2 + 1] = digits[data[i] & 15u];
    }
    out[length * 2] = '\0';
}

static void feed(uint64_t first, uint32_t count)
{
    uint32_t i;
    for (i = 0; i < count; ++i) {
        uint8_t digest[32];
        uint64_t seq = first + i;
        size_t j;
        for (j = 0; j < sizeof(digest); ++j)
            digest[j] = (uint8_t)(seq * 13u + j * 7u);
        if (bb_ingest_frame(seq, seq * 33333333ull, digest, 188u, 700u) != 0)
            exit(3);
    }
}

static FILE *open_output(const char *dir, const char *name, const char *mode)
{
    char path[512];
    FILE *file;
    if (snprintf(path, sizeof(path), "%s/%s", dir, name) >= (int)sizeof(path))
        return NULL;
    file = fopen(path, mode);
    return file;
}

int main(int argc, char **argv)
{
    uint8_t key[32] = {
        0x42, 0x42, 0x44, 0x31, 0x2f, 0x51, 0x4e, 0x58,
        0x2f, 0x45, 0x56, 0x49, 0x44, 0x45, 0x4e, 0x43,
        0x45, 0x2f, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x31,
        0x32, 0x2d, 0x30, 0x32, 0x2f, 0x44, 0x45, 0x4d,
    };
    char label[BB_LABEL_MAX];
    char root_hex[65], mac_hex[65], chain_hex[65], seal_hex[65];
    uint8_t root[32], mac[32], chain[32], seal[32];
    uint8_t *frames;
    uint32_t frame_count;
    int event_index;
    uint64_t event_id;
    FILE *file;
    char path[512];

    if (argc != 2)
        return 2;
    if (bb_init(key) != 0)
        return 3;
    bb_set_event_id_base(0x4242443100000001ull);
    feed(1, 100);
    event_index = bb_trigger(BB_TRIGGER_TRAFFIC_STOP, 101ull * 33333333ull, 30, 5,
                             "Traffic-stop fixture");
    if (event_index < 0)
        return 3;
    feed(101, 5);
    if (bb_event_state_value(event_index) != BB_EVENT_SEALED || !bb_verify_event(event_index))
        return 3;

    if (snprintf(path, sizeof(path), "%s/%llu", argv[1],
                 (unsigned long long)bb_event_id(event_index)) >= (int)sizeof(path))
        return 3;
    if (mkdir(path, 0755) != 0 && errno != EEXIST)
        return 3;

    frame_count = bb_event_frame_count(event_index);
    frames = malloc((size_t)frame_count * BB_FRAME_RECORD_SIZE);
    if (!frames)
        return 3;
    if (bb_copy_event_frames(event_index, frames, (int)frame_count) != (int)frame_count)
        return 3;
    file = open_output(path, "frames.bin", "wb");
    if (!file || fwrite(frames, BB_FRAME_RECORD_SIZE, frame_count, file) != frame_count)
        return 3;
    fclose(file);
    free(frames);

    bb_event_label(event_index, label, (int)sizeof(label));
    bb_event_root(event_index, root);
    bb_event_manifest_mac(event_index, mac);
    bb_event_initial_chain(event_index, chain);
    event_id = bb_event_id(event_index);
    bb_attestation_mac(key, event_id, bb_event_first_seq(event_index),
                       bb_event_last_seq(event_index), bb_event_sealed_ts(event_index),
                       frame_count, bb_event_dropped_frames(event_index), root, mac, seal);
    hex(root, sizeof(root), root_hex);
    hex(mac, sizeof(mac), mac_hex);
    hex(chain, sizeof(chain), chain_hex);
    hex(seal, sizeof(seal), seal_hex);

    file = open_output(path, "manifest.txt", "w");
    if (!file)
        return 3;
    fprintf(file,
            "format=blackbox-dash-qnx/v2\n"
            "event_id=%llu\n"
            "trigger_type=%d\n"
            "trigger_ts_ns=%llu\n"
            "sealed_ts_ns=%llu\n"
            "label=%s\n"
            "first_seq=%llu\n"
            "last_seq=%llu\n"
            "frame_count=%u\n"
            "dropped_frames=%u\n"
            "post_target=%u\n"
            "bytes=%llu\n"
            "initial_chain=%s\n"
            "chain_root=%s\n"
            "manifest_mac=%s\n",
            (unsigned long long)event_id,
            bb_event_type_value(event_index),
            (unsigned long long)bb_event_trigger_ts(event_index),
            (unsigned long long)bb_event_sealed_ts(event_index),
            label,
            (unsigned long long)bb_event_first_seq(event_index),
            (unsigned long long)bb_event_last_seq(event_index),
            frame_count,
            bb_event_dropped_frames(event_index),
            bb_event_post_target(event_index),
            (unsigned long long)bb_event_bytes(event_index),
            chain_hex, root_hex, mac_hex);
    fclose(file);

    file = open_output(path, "seal.txt", "w");
    if (!file)
        return 3;
    fprintf(file,
            "format=blackbox-dash-qnx-seal/v1\n"
            "event_id=%llu\n"
            "first_seq=%llu\n"
            "last_seq=%llu\n"
            "sealed_ts_ns=%llu\n"
            "frame_count=%u\n"
            "dropped_frames=%u\n"
            "chain_root=%s\n"
            "manifest_mac=%s\n"
            "attestation_mac=%s\n",
            (unsigned long long)event_id,
            (unsigned long long)bb_event_first_seq(event_index),
            (unsigned long long)bb_event_last_seq(event_index),
            (unsigned long long)bb_event_sealed_ts(event_index),
            frame_count,
            bb_event_dropped_frames(event_index),
            root_hex, mac_hex, seal_hex);
    fclose(file);
    printf("%s\n", path);
    return 0;
}
