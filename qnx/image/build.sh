#!/bin/sh
# Build a QNX 8.0 QEMU image containing BlackBox Dash.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
QNX_MAKE="$ROOT/qnx"
QNX_BIN="$ROOT/build/qnx"
WORK="$ROOT/build/qnx-image"
ARCH=${QNX_ARCH:-x86_64}

if ! command -v qcc >/dev/null 2>&1; then
    echo "qcc not found. Install QNX SDP 8.0 and source qnxsdp-env.sh." >&2
    echo "See docs/QNX_SETUP.md." >&2
    exit 1
fi
if ! command -v mkqnximage >/dev/null 2>&1; then
    echo "mkqnximage not found. It ships with QNX SDP 8.0." >&2
    exit 1
fi

make -C "$QNX_MAKE" all
rm -rf "$WORK"
mkdir -p "$WORK/local/snippets"

cat > "$WORK/local/snippets/ifs_files.custom" <<EOF
bb_recorder=$QNX_BIN/bb_recorder
bb_sealer=$QNX_BIN/bb_sealer
bb_capture=$QNX_BIN/bb_capture
bb_dashboard=$QNX_BIN/bb_dashboard
bb_ctl=$QNX_BIN/bb_ctl
bb_ham=$QNX_BIN/bb_ham
bb_stress=$QNX_BIN/bb_stress
blackbox.start=$ROOT/qnx/startup/blackbox.start
blackbox.prestart=$ROOT/qnx/startup/blackbox.prestart
native-test-v3.sh=$ROOT/scripts/native-test-v3.sh
ham=$QNX_TARGET/x86_64/usr/sbin/ham
libham.so.2=$QNX_TARGET/x86_64/usr/lib/libham.so.2
media/frame_000.jpg=$ROOT/qnx/media/frame_000.jpg
media/frame_001.jpg=$ROOT/qnx/media/frame_001.jpg
media/frame_002.jpg=$ROOT/qnx/media/frame_002.jpg
media/frame_003.jpg=$ROOT/qnx/media/frame_003.jpg
media/frame_004.jpg=$ROOT/qnx/media/frame_004.jpg
media/frame_005.jpg=$ROOT/qnx/media/frame_005.jpg
media/frame_006.jpg=$ROOT/qnx/media/frame_006.jpg
media/frame_007.jpg=$ROOT/qnx/media/frame_007.jpg
EOF

cat > "$WORK/local/snippets/post_start.custom" <<'EOF'
sh /proc/boot/blackbox.prestart &
EOF

cd "$WORK"
mkqnximage --type=qemu --arch="$ARCH" --build --noprompt --force

cat <<EOF

Image built:
  $WORK/output/ifs.bin
  $WORK/output/disk-qemu.vmdk (or output/disk-qemu)

Boot it with:
  $ROOT/qnx/image/run-qemu.sh
EOF
