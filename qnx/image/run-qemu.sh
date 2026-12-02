#!/bin/sh
# Boot the built image with QEMU and keep the serial console in this terminal.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
WORK=${QNX_IMAGE_DIR:-$ROOT/build/qnx-image}
IFS_BIN="$WORK/output/ifs.bin"
DISK="$WORK/output/disk-qemu.vmdk"
[ -f "$DISK" ] || DISK="$WORK/output/disk-qemu"

if ! command -v qemu-system-x86_64 >/dev/null 2>&1; then
    echo "qemu-system-x86_64 not found: apt install qemu-system-x86" >&2
    exit 1
fi
[ -f "$IFS_BIN" ] || { echo "missing $IFS_BIN; run qnx/image/build.sh first" >&2; exit 1; }
[ -f "$DISK" ] || { echo "missing QEMU disk under $WORK/output" >&2; exit 1; }

KVM=""
[ -w /dev/kvm ] && KVM="--enable-kvm"

exec qemu-system-x86_64 \
    $KVM \
    -drive "file=$DISK,if=ide,id=drv0" \
    -kernel "$IFS_BIN" \
    -nographic \
    -serial mon:stdio \
    -object rng-random,filename=/dev/urandom,id=rng0 \
    -device virtio-rng-pci,rng=rng0 \
    -smp 4 \
    -m 2048 \
    --cpu host,host-phys-bits-limit=40
