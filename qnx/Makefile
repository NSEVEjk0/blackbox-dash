QCC ?= qcc
QNX_ARCH ?= ntox86_64
QNX_TARGET ?= /nonexistent
BUILD ?= ../build/qnx
CFLAGS ?= -Vgcc_$(QNX_ARCH) -D_QNX_SOURCE -O2 -g -std=c11 -Wall -Wextra \
	-I../core -Isrc -I$(QNX_TARGET)/usr/include

CORE := ../core/blackbox_core.c ../core/bb_sha256.c
COMMON := src/bb_common.c
TARGETS := bb_recorder bb_sealer bb_capture bb_dashboard bb_ctl bb_ham bb_stress

.PHONY: all clean check

all: $(addprefix $(BUILD)/,$(TARGETS))

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/bb_recorder: $(CORE) $(COMMON) src/bb_recorder.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@

$(BUILD)/bb_sealer: $(CORE) $(COMMON) src/bb_sealer.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@

$(BUILD)/bb_capture: $(CORE) $(COMMON) src/bb_capture.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@

$(BUILD)/bb_dashboard: $(CORE) $(COMMON) src/bb_dashboard.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@

$(BUILD)/bb_ctl: $(CORE) $(COMMON) src/bb_ctl.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@

$(BUILD)/bb_ham: ../core/bb_sha256.c $(COMMON) src/bb_ham.c | $(BUILD)
	$(QCC) $(CFLAGS) $^ -o $@ -lham

$(BUILD)/bb_stress: src/bb_stress.c | $(BUILD)
	$(QCC) $(CFLAGS) $< -o $@

check:
	@echo "QCC=$(QCC) QNX_TARGET=$(QNX_TARGET)"
	@command -v $(QCC) >/dev/null || (echo "qcc is required; see docs/QNX_SETUP.md"; exit 1)
	@test -n "$(QNX_TARGET)" && test -d "$(QNX_TARGET)" || (echo "QNX_TARGET is not a directory"; exit 1)

clean:
	rm -rf $(BUILD)
