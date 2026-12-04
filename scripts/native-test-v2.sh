#!/usr/bin/env bash
# Native QNX test session v2: real media, HAM recorder supervision.
# Run INSIDE the QEMU serial console after boot.
set -u

echo '=== V2 BASELINE ==='
uname -a
pidin ar | grep -E 'bb_|/ham' | head -10
ls -la /data/blackbox/media | head -12
bb_ctl status

echo '=== MEDIA FRAMES CHECK ==='
bb_ctl status | head -1

echo '=== HAM UI KILL ==='
DASH_BEFORE=$(cat /data/blackbox/dashboard.pid)
bb_ctl killui
sleep 5
DASH_AFTER=$(cat /data/blackbox/dashboard.pid)
echo "DASH_BEFORE=$DASH_BEFORE DASH_AFTER=$DASH_AFTER"
if [ "$DASH_BEFORE" != "$DASH_AFTER" ]; then echo 'HAM_UI_RESULT=RESTARTED_NEW_PID'; else echo 'HAM_UI_RESULT=FAIL_SAME_PID'; fi

echo '=== HAM RECORDER KILL ==='
REC_BEFORE=$(cat /data/blackbox/recorder.pid)
kill -9 "$REC_BEFORE"
sleep 6
REC_AFTER=$(cat /data/blackbox/recorder.pid)
echo "REC_BEFORE=$REC_BEFORE REC_AFTER=$REC_AFTER"
if [ "$REC_BEFORE" != "$REC_AFTER" ]; then echo 'HAM_RECORDER_RESULT=RESTARTED_NEW_PID'; else echo 'HAM_RECORDER_RESULT=FAIL_SAME_PID'; fi

echo '=== CPU FLOOD ==='
bb_ctl stress
sleep 3
bb_ctl status

echo '=== IMPACT SEAL ==='
bb_ctl crash
sleep 3
bb_ctl status

echo '=== TRAFFIC-STOP SEAL ==='
bb_ctl stop
sleep 3
bb_ctl status

echo '=== EVENT DIRS ==='
ls -1 /data/blackbox/events
echo '=== EVENT MEDIA ==='
for d in /data/blackbox/events/*; do
  echo "--- $d"
  ls -la "$d/media" 2>/dev/null | head -6
  grep '^media_' "$d/manifest.txt" 2>/dev/null | head -6
done

echo '=== EVIDENCE COLLECTION ==='
mkdir -p /data/blackbox/evidence
{
  echo 'BlackBox Dash native QNX evidence v2'
  echo '====================================='
  date
  uname -a
  echo '--- HAM daemon ---'
  cat /proc/ham/.info
  echo '--- HAM entities ---'
  for e in /proc/ham/blackbox-ui /proc/ham/blackbox-recorder; do
    echo "[$e]"
    cat "$e/.info" 2>/dev/null
  done
  echo '--- processes ---'
  pidin ar | grep -E 'bb_|/ham' | head -20
  echo '--- recorder status ---'
  bb_ctl status
  echo '--- event files ---'
  find /data/blackbox/events -maxdepth 2 -type f -print | sort
  echo '--- media hashes ---'
  md5sum /data/blackbox/media/* 2>/dev/null
  echo '--- manifest media lines ---'
  grep -h '^media_' /data/blackbox/events/*/manifest.txt 2>/dev/null | head -20
} > /data/blackbox/evidence/native-evidence-v2.txt 2>&1
echo 'EVIDENCE_FILE_CREATED'
ls -l /data/blackbox/evidence/native-evidence-v2.txt
md5sum /data/blackbox/evidence/native-evidence-v2.txt
