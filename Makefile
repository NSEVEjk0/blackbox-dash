CC ?= cc
CLANG ?= clang
CFLAGS ?= -std=c11 -O2 -g -Wall -Wextra -Werror
CPPFLAGS ?= -Icore
SANITIZERS ?= -fsanitize=address,undefined -fno-omit-frame-pointer

BUILD := build
CORE_SRC := core/blackbox_core.c core/bb_sha256.c
WASM_RUNTIME_SRC := core/bb_wasm_runtime.c

.PHONY: all check test test-sanitize test-wasm test-native test-samples test-site qnx-check wasm clean

all: $(BUILD)/test_core

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/test_core: $(CORE_SRC) tests/test_core.c | $(BUILD)
	$(CC) $(CFLAGS) $(CPPFLAGS) $(CORE_SRC) tests/test_core.c -o $@

$(BUILD)/export_native_fixture: $(CORE_SRC) tests/export_native_fixture.c | $(BUILD)
	$(CC) $(CFLAGS) $(CPPFLAGS) $(CORE_SRC) tests/export_native_fixture.c -o $@

test: $(BUILD)/test_core
	./$(BUILD)/test_core

test-sanitize: | $(BUILD)
	$(CC) $(CFLAGS) $(SANITIZERS) $(CPPFLAGS) $(CORE_SRC) tests/test_core.c -o $(BUILD)/test_core_sanitize
	ASAN_OPTIONS=detect_leaks=0 ./$(BUILD)/test_core_sanitize

qnx-check: | $(BUILD)
	@mkdir -p $(BUILD)/stub-check
	@for name in recorder sealer capture dashboard ctl ham stress; do \
		case $$name in \
			recorder) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_recorder.c" ;; \
			sealer) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_sealer.c" ;; \
			capture) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_capture.c" ;; \
			dashboard) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_dashboard.c" ;; \
			ctl) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_ctl.c" ;; \
			ham) src="core/blackbox_core.c core/bb_sha256.c qnx/src/bb_common.c qnx/src/bb_ham.c" ;; \
			stress) src="qnx/src/bb_stress.c" ;; \
		esac; \
		$(CC) $(CFLAGS) -D_POSIX_C_SOURCE=200809L $(CPPFLAGS) -Iqnx/src -Itests/qnx_stubs \
			$$src tests/qnx_stubs/qnx_stubs.c -o $(BUILD)/stub-check/bb_$$name || exit 1; \
		echo "qnx stub link check: bb_$$name"; \
	done

test-wasm: wasm
	node tests/test_wasm.mjs

test-native: $(BUILD)/export_native_fixture | $(BUILD)
	@rm -rf $(BUILD)/native-fixture
	@mkdir -p $(BUILD)/native-fixture
	@event_dir=$$(./$(BUILD)/export_native_fixture $(BUILD)/native-fixture) && \
		node tests/test_native_bundle.mjs "$$event_dir"

test-samples: wasm
	node tools/verify-bundle.mjs web/samples/clean.json
	@if node tools/verify-bundle.mjs web/samples/tampered.json >/dev/null 2>&1; then \
		echo "tampered sample was accepted" >&2; exit 1; \
	else \
		echo "tampered sample rejected as expected"; \
	fi

test-site:
	BASE_URL="$(BASE_URL)" REQUIRE_HEADERS="$(REQUIRE_HEADERS)" node tools/check-site.mjs

check: test test-sanitize qnx-check test-wasm test-native test-samples
	@echo "all checks: ok"

wasm: | $(BUILD)
	$(CLANG) --target=wasm32 -nostdlib -O3 -ffreestanding -fno-builtin \
		-Icore -Wl,--no-entry -Wl,--export-memory -Wl,--initial-memory=4194304 -Wl,--export=__heap_base \
		-Wl,--export=bb_init -Wl,--export=bb_reset \
		-Wl,--export=bb_set_event_id_base \
		-Wl,--export=bb_sha256 \
		-Wl,--export=bb_ingest_frame -Wl,--export=bb_trigger \
		-Wl,--export=bb_verify_event -Wl,--export=bb_verify_event_with_digest \
		-Wl,--export=bb_stat_frames_ingested -Wl,--export=bb_stat_frames_dropped \
		-Wl,--export=bb_stat_frames_evicted -Wl,--export=bb_stat_events_sealed \
		-Wl,--export=bb_stat_last_seq -Wl,--export=bb_stat_last_ts_ns \
		-Wl,--export=bb_stat_ring_count -Wl,--export=bb_stat_ring_capacity \
		-Wl,--export=bb_stat_last_latency_us -Wl,--export=bb_stat_max_latency_us \
		-Wl,--export=bb_stat_active_event -Wl,--export=bb_copy_chain \
		-Wl,--export=bb_event_used -Wl,--export=bb_event_state_value \
		-Wl,--export=bb_event_type_value -Wl,--export=bb_event_id \
		-Wl,--export=bb_event_trigger_ts -Wl,--export=bb_event_sealed_ts \
		-Wl,--export=bb_event_first_seq -Wl,--export=bb_event_last_seq \
		-Wl,--export=bb_event_bytes -Wl,--export=bb_event_frame_count \
		-Wl,--export=bb_event_dropped_frames -Wl,--export=bb_event_root \
		-Wl,--export=bb_event_manifest_mac -Wl,--export=bb_event_initial_chain \
		-Wl,--export=bb_event_post_target -Wl,--export=bb_event_label \
		-Wl,--export=bb_copy_recent_frames -Wl,--export=bb_copy_event_frames \
	$(WASM_RUNTIME_SRC) $(CORE_SRC) -o web/engine.wasm

clean:
	rm -rf $(BUILD) web/engine.wasm
