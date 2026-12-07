#!/bin/sh
# Run inside the QNX 8.0 guest after blackbox.start is online.
set -u

OUT=/data/blackbox/evidence/native-evidence-v3.txt
export PATH=/proc/boot:/data/blackbox/bin:/system/bin:$PATH
mkdir -p /data/blackbox/evidence
exec 3>&1
exec >"$OUT" 2>&1

echo "BlackBox Dash native QNX 8.0 evidence v3"
echo "=========================================="
date
uname -a
echo

i=0
while [ ! -f /data/blackbox/ready ] && [ "$i" -lt 60 ]; do
    sleep 1
    i=$((i + 1))
done
echo "READY_WAIT_ATTEMPTS=$i"
echo

echo "===== BASELINE ====="
ls -l /data/blackbox/media
bb_ctl status
echo

echo "===== HAM UI KILL 1 ====="
DASH_BEFORE=$(cat /data/blackbox/dashboard.pid)
bb_ctl killui
sleep 6
DASH_AFTER=$(cat /data/blackbox/dashboard.pid)
echo "DASH_BEFORE=$DASH_BEFORE DASH_AFTER=$DASH_AFTER"
if [ "$DASH_BEFORE" != "$DASH_AFTER" ]; then
    echo "HAM_UI_RESULT=RESTARTED_NEW_PID"
else
    echo "HAM_UI_RESULT=FAIL_SAME_PID"
fi
bb_ctl status
echo

echo "===== HAM UI KILL 2 ====="
DASH_BEFORE=$(cat /data/blackbox/dashboard.pid)
bb_ctl killui
sleep 6
DASH_AFTER=$(cat /data/blackbox/dashboard.pid)
echo "DASH_BEFORE=$DASH_BEFORE DASH_AFTER=$DASH_AFTER"
if [ "$DASH_BEFORE" != "$DASH_AFTER" ]; then
    echo "HAM_UI_RESULT_2=RESTARTED_NEW_PID"
else
    echo "HAM_UI_RESULT_2=FAIL_SAME_PID"
fi
bb_ctl status
echo

echo "===== HAM RECORDER KILL ====="
REC_BEFORE=$(cat /data/blackbox/recorder.pid)
kill -9 "$REC_BEFORE"
sleep 8
REC_AFTER=$(cat /data/blackbox/recorder.pid)
echo "REC_BEFORE=$REC_BEFORE REC_AFTER=$REC_AFTER"
if [ "$REC_BEFORE" != "$REC_AFTER" ]; then
    echo "HAM_RECORDER_RESULT=RESTARTED_NEW_PID"
else
    echo "HAM_RECORDER_RESULT=FAIL_SAME_PID"
fi
bb_ctl status
echo

echo "===== WAIT FOR RING REFILL AFTER RECORDER RESTART ====="
sleep 95
echo "RING_REFILL_WAIT=95s"
bb_ctl status
echo

echo "===== CPU FLOOD ====="
bb_ctl status
bb_ctl stress
for i in 1 2 3 4 5; do
    sleep 1
    echo "FLOOD_SAMPLE=$i"
    bb_ctl status
done
sleep 8
echo "FLOOD_COMPLETE"
bb_ctl status
echo

echo "===== IMPACT SEAL ====="
bb_ctl crash
sleep 7
bb_ctl status
echo

echo "===== TRAFFIC-STOP SEAL ====="
bb_ctl stop
sleep 9
bb_ctl status
echo

echo "===== MANUAL SEAL ====="
bb_ctl seal
sleep 3
bb_ctl status
echo

echo "===== EVENT FILES ====="
ls -1 /data/blackbox/events
for d in /data/blackbox/events/*; do
    echo "--- EVENT_DIR=$d"
    sed -n '1,17p' "$d/manifest.txt"
    find "$d/media" -type f -print
    cat "$d/seal.txt"
done
find /data/blackbox/events -type f -print
echo

echo "===== FINAL PROCESS STATE ====="
cat /proc/ham/.info
cat /data/blackbox/dashboard.pid
cat /data/blackbox/recorder.pid
echo

cp /proc/boot/native-test-v3.sh /data/blackbox/evidence/native-test-v3.sh 2>/dev/null || true
echo "V3_TEST_RESULT=COMPLETE"
touch /tmp/v3-done
echo "V3_TEST_COMPLETE" >&3
