#!/bin/bash
# Compares every note in a folder of session folders with the known sound, and fails when sound is
# missing that no gap in its session.json accounts for. usage: measure.sh <folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../../../../.." && pwd)
(cd "$root/packages/voice-recorder/native" && env -u IPHONEOS_DEPLOYMENT_TARGET cargo build --release --locked -p ieum-voice-tool)
tool=$root/packages/voice-recorder/native/target/release/ieum-voice-tool
bad=0
for session in "$1"/*/; do
  files=()
  for f in "$session"audio/*.opus; do files+=(--in "$f"); done
  "$tool" range "${files[@]}" --from-ms 0 --to-ms 99999999 --format s16 > "$session/sound.s16"
  echo "-- $(basename "$session")"
  node "$root/apps/mobile/scripts/voice-test-sound.mjs" "${session}session.json" "$session/sound.s16" || bad=1
done
exit $bad
